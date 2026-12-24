import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createTestApp, type TestApp } from './support/app.ts';
import { type Client, createClient } from './support/client.ts';

const KEY = { 'x-api-key': 'catraca-parceiro-local' };
const CARD = '4000000000000001';
const SLOW_DECLINED = '4000000000000004';
const SLOW = '4000000000000003';

let ctx: TestApp;
let organizer: Client;
let origin: string;
before(async () => {
  // A resposta lenta demora o bastante para o teste ver o ingresso pendente.
  ctx = await createTestApp({ GATEWAY_SLOW_MS: '1500-1600' });
  organizer = createClient(ctx.app);
  await organizer.login('organizador.a@catraca.local', 'catraca-a');
  origin = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
});
after(() => ctx.close());

const form = (capacity: string, name = 'Sarau', price = '100,00') => ({
  name,
  startsAt: '2099-05-01T20:00',
  venue: 'Galpão',
  capacity,
  price,
});

async function createEvent(capacity = '5', name?: string): Promise<string> {
  const response = await organizer.post('/organizador/eventos', form(capacity, name));
  return String(response.headers.location).split('/').at(-1) as string;
}

const publish = (id: string) => organizer.post(`/organizador/eventos/${id}/publicar`);

async function publishedEvent(capacity = '5', name?: string): Promise<string> {
  const id = await createEvent(capacity, name);
  await publish(id);
  return id;
}

const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers: KEY });

function postRaw(url: string, payload?: string, type = 'application/json') {
  return ctx.app.inject({
    method: 'POST',
    url,
    headers: { ...KEY, ...(type && { 'content-type': type }) },
    ...(payload !== undefined && { payload }),
  });
}

const purchaseUrl = (eventId: string) => `/api/partner/events/${eventId}/purchases`;

const buy = (eventId: string, cardNumber: unknown = CARD, buyerEmail: unknown = 'a@b.com') =>
  postRaw(purchaseUrl(eventId), JSON.stringify({ buyerEmail, cardNumber }));

const listed = async (id: string) =>
  (await get('/api/partner/events')).json().find((event: { id: string }) => event.id === id);

const ticket = async (id: string) => (await get(`/api/partner/tickets/${id}`)).json();

const count = async (eventId: string) =>
  (await ctx.pool.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]))
    .rows[0].n as number;

async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (await condition()) return;
    await sleep(20);
  }
  assert.fail('a condição não se cumpriu');
}

function assertError(response: { statusCode: number; body: string }, status: number, code: string) {
  assert.equal(response.body, `{"error":"${code}"}`);
  assert.equal(response.statusCode, status);
}

const ROUTES = [
  ['GET', '/api/partner/events'],
  ['POST', '/api/partner/events/evt_x/purchases'],
  ['GET', '/api/partner/tickets/tkt_x'],
] as const;

test('F04-C1: sem chave, com chave errada ou vazia, as rotas respondem 401', async () => {
  const headers = [{}, { 'x-api-key': 'errada' }, { 'x-api-key': '' }];
  for (const [method, url] of [...ROUTES, ['GET', '/api/partner/nada'] as const]) {
    for (const sent of headers) {
      const response = await ctx.app.inject({ method, url, headers: sent });
      assert.equal(response.statusCode, 401, url);
      assert.equal(response.body, '{"error":"unauthorized"}');
    }
  }
});

test('F04-C1: a chave vem antes do corpo ilegível e do endereço malformado', async () => {
  const broken = await ctx.app.inject({
    method: 'POST',
    url: purchaseUrl('evt_x'),
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });
  assertError(broken, 401, 'unauthorized');
  for (const url of ['/api/partner/tickets/%ff', `/api/partner/tickets/${'a'.repeat(150)}`]) {
    assertError(await ctx.app.inject({ method: 'GET', url }), 401, 'unauthorized');
  }
});

test('rota desconhecida sob o prefixo responde 404 em JSON, mesmo com corpo quebrado', async () => {
  assertError(await get('/api/partner/nada'), 404, 'not_found');
  assertError(await get('/api/partner'), 404, 'not_found');
  assertError(await postRaw('/api/partner/nada', '{'), 404, 'not_found');
});

test('id que o roteador recusaria segue a ordem normal dos erros', async () => {
  for (const id of ['%ff', '%', 'a'.repeat(150), 'evt_%00']) {
    assertError(await get(`/api/partner/tickets/${id}`), 404, 'ticket_not_found');
    assertError(await buy(id), 404, 'event_not_available');
    assertError(await postRaw(purchaseUrl(id), '{}'), 422, 'invalid_request');
  }
  assertError(await get('/api/partner/tickets/%ff?x=1'), 404, 'ticket_not_found');
});

test('F04-C2: lista só o que está à venda, com os cinco campos', async () => {
  const draft = await createEvent();
  const id = await publishedEvent('3', 'Feira');
  assert.deepEqual(await listed(id), {
    id,
    name: 'Feira',
    startsAt: '2099-05-01T20:00:00-03:00',
    priceCents: 10_000,
    availableSeats: 3,
  });
  assert.equal(await listed(draft), undefined);
});

test('F04-C3 e F04-C5: a compra não espera o gateway e a consulta acompanha', async () => {
  const id = await publishedEvent();
  const started = Date.now();
  const response = await buy(id, SLOW, ' Alguem@Exemplo.com ');
  assert.ok(Date.now() - started < 1400);
  assert.equal(response.statusCode, 202);
  const bought = response.json();
  assert.deepEqual(Object.keys(bought), ['ticketId', 'code', 'status']);
  assert.equal(bought.status, 'pending');
  const expected = { ...bought, eventId: id, checkedIn: false };
  assert.deepEqual(await ticket(bought.ticketId), expected);
  const stored = await ctx.pool.query('SELECT * FROM tickets WHERE id = $1', [bought.ticketId]);
  assert.equal(stored.rows[0].buyer_email, 'alguem@exemplo.com');
  assert.equal(stored.rows[0].channel, 'partner');
  assert.equal(stored.rows[0].participant_id, null);
  await until(async () => (await ticket(bought.ticketId)).status === 'confirmed');

  const declined = (await buy(id, '4000000000000002')).json();
  await until(async () => (await ticket(declined.ticketId)).status === 'declined');
});

test('F04-C5: a consulta reflete entrada e estorno, e o inexistente responde 404', async () => {
  const bought = (await buy(await publishedEvent())).json();
  await until(async () => (await ticket(bought.ticketId)).status === 'confirmed');
  await ctx.pool.query(
    "UPDATE tickets SET status = 'refunded', checked_in_at = now() WHERE id = $1",
    [bought.ticketId],
  );
  const found = await ticket(bought.ticketId);
  assert.equal(found.status, 'refunded');
  assert.equal(found.checkedIn, true);
  assertError(await get('/api/partner/tickets/tkt_nao_existe'), 404, 'ticket_not_found');
});

test('F04-C4: corpo inválido ou ilegível responde 422 e não cria ingresso', async () => {
  const id = await publishedEvent();
  const invalid = [
    // Sem um dos campos: `buy(id, undefined)` cairia no valor padrão do parâmetro.
    await postRaw(purchaseUrl(id), JSON.stringify({ cardNumber: CARD })),
    await postRaw(purchaseUrl(id), JSON.stringify({ buyerEmail: 'a@b.com' })),
    await buy(id, CARD, 'abc'),
    await buy(id, CARD, `${'a'.repeat(250)}@b.com`),
    await buy(id, CARD, 1),
    await buy(id, '123'),
    await buy(id, `${CARD}1`),
    await buy(id, ` ${CARD}`),
    await buy(id, Number(CARD)),
    await postRaw(purchaseUrl(id), '{'),
    await postRaw(purchaseUrl(id), ''),
    await postRaw(purchaseUrl(id)),
    await postRaw(purchaseUrl(id), undefined, ''),
    await postRaw(purchaseUrl(id), '[]'),
    await postRaw(purchaseUrl(id), 'null'),
    await postRaw(purchaseUrl(id), '{"__proto__":{}}'),
    await postRaw(purchaseUrl(id), `buyerEmail=a@b.com&cardNumber=${CARD}`, 'text/plain'),
    await postRaw(purchaseUrl(id), '{}', 'application/xml'),
    await postRaw(purchaseUrl(id), '{}', 'abc'),
    await postRaw(purchaseUrl(id), `"${'a'.repeat(2_000_000)}"`),
  ];
  for (const response of invalid) assertError(response, 422, 'invalid_request');
  assert.equal(await count(id), 0);
});

test('F04-C4: os erros seguem a ordem 422, 404, 409', async () => {
  const draft = await createEvent();
  assertError(await buy('evt_nao_existe'), 404, 'event_not_available');
  assertError(await buy(draft), 404, 'event_not_available');
  const full = await publishedEvent('1');
  assert.equal((await buy(full, SLOW)).statusCode, 202);
  assertError(await buy('evt_nao_existe', '123'), 422, 'invalid_request');
  assertError(await buy(full, '123'), 422, 'invalid_request');
  assertError(await buy(full, CARD, 'abc'), 422, 'invalid_request');
  assertError(await buy(full), 409, 'sold_out');
  assert.equal((await listed(full)).availableSeats, 0);
});

test('F04-C6: 30 compras HTTP simultâneas em lotação 5 vendem 5, em várias rodadas', async () => {
  for (let round = 0; round < 3; round++) {
    const id = await publishedEvent('5', `Rajada ${round}`);
    const statuses = await Promise.all(
      Array.from({ length: 30 }, async () => {
        const response = await fetch(`${origin}${purchaseUrl(id)}`, {
          method: 'POST',
          headers: { ...KEY, 'content-type': 'application/json' },
          body: JSON.stringify({ buyerEmail: 'a@b.com', cardNumber: SLOW }),
        });
        await response.arrayBuffer();
        return response.status;
      }),
    );
    assert.equal(statuses.filter((status) => status === 202).length, 5);
    assert.equal(statuses.filter((status) => status === 409).length, 25);
    assert.equal(await count(id), 5);
  }
});

test('XF-05: o evento chega à API só depois de publicado, e a edição aparece', async () => {
  const id = await createEvent('5', 'Antes');
  assert.equal(await listed(id), undefined);
  await publish(id);
  assert.equal((await listed(id)).name, 'Antes');
  await organizer.post(`/organizador/eventos/${id}/editar`, form('7', 'Depois', '12,34'));
  const after = await listed(id);
  assert.equal(after.name, 'Depois');
  assert.equal(after.priceCents, 1234);
  assert.equal(after.availableSeats, 7);
});

test('XF-06: vitrine e API disputam as mesmas vagas', async () => {
  const id = await publishedEvent('2', 'Dois canais');
  const participant = createClient(ctx.app);
  await participant.login('participante@catraca.local', 'catraca-p');
  assert.equal((await buy(id, SLOW_DECLINED)).statusCode, 202);
  await participant.post(`/eventos/${id}/comprar`, { cardNumber: CARD });
  assert.equal((await listed(id)).availableSeats, 0);
  assertError(await buy(id), 409, 'sold_out');
  assert.match((await participant.get(`/eventos/${id}`)).body, /Ingressos esgotados/);
  await until(async () => (await listed(id)).availableSeats === 1);

  const { rows } = await ctx.pool.query(
    "SELECT id FROM tickets WHERE event_id = $1 AND channel = 'storefront'",
    [id],
  );
  const found = await ticket(rows[0].id);
  assert.equal(found.eventId, id);
  assert.ok((await participant.get('/meus-ingressos')).body.includes(found.code));
});

test('falha inesperada responde 500 sem detalhe', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  t.mock.method(ctx.pool, 'query', async () => {
    throw new Error('banco fora');
  });
  assertError(await get('/api/partner/events'), 500, 'internal_error');
  assert.equal(log.mock.callCount(), 1);
});
