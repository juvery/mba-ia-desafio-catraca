import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadDashboard } from '../src/features/dashboard/dashboard.ts';
import { createTestApp, type TestApp } from './support/app.ts';
import { type Client, createClient } from './support/client.ts';

const APPROVED = '4000000000000001';
const DECLINED = '4000000000000002';
const SLOW = '4000000000000003';

let ctx: TestApp;
let owner: Client;
let participant: Client;
before(async () => {
  // Resposta rápida folgada: dá tempo de ler o painel com o ingresso ainda pendente. A lenta
  // vence depois de o teste cancelar o evento, e antes do limite da sondagem.
  ctx = await createTestApp({ GATEWAY_FAST_MS: '700-800', GATEWAY_SLOW_MS: '2000-2100' });
  owner = await loggedIn('organizador.a@catraca.local', 'catraca-a');
  participant = await loggedIn('participante@catraca.local', 'catraca-p');
});
after(() => ctx.close());

let serial = 0;
async function insertEvent(capacity = 50, priceCents = 10_000): Promise<string> {
  const id = `evt_painel_${++serial}`;
  await ctx.pool.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, 'usr_seed_organizador_a', 'Sarau', 'Galpão', now() + interval '30 days', $2,
             $3, 'published')`,
    [id, capacity, priceCents],
  );
  return id;
}

async function insertTickets(
  eventId: string,
  status: string,
  { count = 1, priceCents = 10_000, checkedIn = false } = {},
): Promise<void> {
  await ctx.pool.query(
    `INSERT INTO tickets
       (id, event_id, buyer_email, channel, code, price_cents, status, checked_in_at)
     SELECT 'tkt_' || $1 || '_' || n, $2, 'alguem@exemplo.com', 'partner',
            'P' || $1 || '_' || n, $3, $4, CASE WHEN $5 THEN now() END
       FROM generate_series(1, $6::int) AS n`,
    [++serial, eventId, priceCents, status, checkedIn, count],
  );
}

const numbersOf = (id: string, capacity: number, status: 'published' | 'cancelled') =>
  loadDashboard(ctx.pool, { id, capacity, status });

test('F07-C1 e C3: cada status conta só no seu número', async () => {
  const id = await insertEvent();
  const other = await insertEvent();
  await insertTickets(id, 'confirmed', { count: 2 });
  await insertTickets(id, 'confirmed', { priceCents: 15_000, checkedIn: true });
  await insertTickets(id, 'pending', { count: 4 });
  await insertTickets(id, 'declined', { count: 5 });
  await insertTickets(id, 'cancelled', { count: 6, checkedIn: true });
  await insertTickets(id, 'refunded', { count: 7, checkedIn: true });
  await insertTickets(other, 'confirmed', { count: 9 });

  assert.deepEqual(await numbersOf(id, 50, 'published'), {
    confirmed: 3,
    pending: 4,
    checkedIn: 1,
    availableSeats: 43,
    revenueCents: 35_000,
    refunded: 7,
  });
  assert.equal((await numbersOf(id, 50, 'cancelled')).availableSeats, 0);
});

test('F07-C1: evento sem vendas é todo zero, com a lotação inteira livre', async () => {
  const id = await insertEvent(5);
  assert.deepEqual(await numbersOf(id, 5, 'published'), {
    confirmed: 0,
    pending: 0,
    checkedIn: 0,
    availableSeats: 5,
    revenueCents: 0,
    refunded: 0,
  });
});

test('F07-C2: a receita passa do limite do inteiro de 32 bits', async () => {
  const id = await insertEvent();
  await insertTickets(id, 'confirmed', { count: 30, priceCents: 100_000_000 });
  assert.equal((await numbersOf(id, 50, 'published')).revenueCents, 3_000_000_000);
});

async function loggedIn(email: string, password: string): Promise<Client> {
  const client = createClient(ctx.app);
  await client.login(email, password);
  return client;
}

const managementPath = (id: string) => `/organizador/eventos/${id}`;

const eventForm = (capacity: number, price = '100,00') => ({
  name: 'Sarau',
  startsAt: '2099-05-01T20:00',
  venue: 'Galpão',
  capacity: String(capacity),
  price,
});

async function publishedEvent(capacity = 5): Promise<string> {
  const response = await owner.post('/organizador/eventos', eventForm(capacity));
  const id = String(response.headers.location).split('/').at(-1) as string;
  await owner.post(`${managementPath(id)}/publicar`);
  return id;
}

async function edit(id: string, capacity: number, price?: string): Promise<void> {
  const response = await owner.post(`${managementPath(id)}/editar`, eventForm(capacity, price));
  assert.equal(response.statusCode, 302);
}

const LABELS = [
  'Confirmados',
  'Pendentes',
  'Check-ins',
  'Vagas disponíveis',
  'Receita',
  'Estornados',
];

/** Lê a página como o roteiro do avaliador: sem as marcas, o número logo depois do rótulo. */
async function panel(id: string): Promise<string> {
  const { body } = await owner.get(managementPath(id));
  const text = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return LABELS.map((label) => new RegExp(`${label}:? (R\\$ [\\d.,]+|\\d+)`).exec(text)?.[1]).join(
    ' / ',
  );
}

async function storefrontBuy(id: string, cardNumber = APPROVED): Promise<void> {
  const response = await participant.post(`/eventos/${id}/comprar`, { cardNumber });
  assert.equal(response.headers.location, '/meus-ingressos');
}

async function apiBuy(id: string, cardNumber = APPROVED): Promise<void> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: `/api/partner/events/${id}/purchases`,
    headers: { 'x-api-key': ctx.config.partnerApiKey },
    payload: { buyerEmail: 'a@b.com', cardNumber },
  });
  assert.equal(response.statusCode, 202);
}

/** Sonda até o worker ter aplicado todas as respostas do gateway para o evento. */
async function settled(id: string): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const { rowCount } = await ctx.pool.query(
      `SELECT 1 FROM payments JOIN tickets ON tickets.id = payments.ticket_id
        WHERE event_id = $1 AND processed_at IS NULL`,
      [id],
    );
    if (!rowCount) return;
    await sleep(10);
  }
  assert.fail('o gateway não respondeu em 5 s');
}

async function codesOf(id: string): Promise<string[]> {
  const { rows } = await ctx.pool.query<{ code: string }>(
    'SELECT code FROM tickets WHERE event_id = $1 ORDER BY created_at',
    [id],
  );
  return rows.map((row) => row.code);
}

const checkIn = (id: string, code = '') => owner.post(`${managementPath(id)}/check-in`, { code });

test('F07-C1: o painel é a primeira seção em rascunho, publicado e cancelado', async () => {
  const response = await owner.post('/organizador/eventos', eventForm(5));
  const path = String(response.headers.location);
  const id = path.split('/').at(-1) as string;
  const firstSection = async () => /<section id="([^"]+)">/.exec((await owner.get(path)).body)?.[1];
  const empty = '0 / 0 / 0 / 5 / R$ 0,00 / 0';

  assert.equal(await firstSection(), 'painel');
  assert.equal(await panel(id), empty);
  await owner.post(`${path}/publicar`);
  assert.equal(await firstSection(), 'painel');
  assert.equal(await panel(id), empty);
  await owner.post(`${path}/cancelar`);
  assert.equal(await firstSection(), 'painel');
  assert.equal(await panel(id), '0 / 0 / 0 / 0 / R$ 0,00 / 0');
});

test('F07-C1: cada número da página bate com os ingressos no banco, nos dois canais', async () => {
  const id = await publishedEvent(10);
  await storefrontBuy(id);
  await apiBuy(id);
  await apiBuy(id, DECLINED);
  await settled(id);
  await storefrontBuy(id, SLOW);

  const { rows } = await ctx.pool.query<{ status: string; price: number }>(
    'SELECT status, price_cents AS price FROM tickets WHERE event_id = $1',
    [id],
  );
  const confirmed = rows.filter((row) => row.status === 'confirmed');
  const pending = rows.filter((row) => row.status === 'pending').length;
  const revenue = confirmed.reduce((sum, row) => sum + row.price, 0);
  assert.deepEqual([confirmed.length, pending, revenue], [2, 1, 20_000]);
  assert.equal(await panel(id), '2 / 1 / 0 / 7 / R$ 200,00 / 0');
});

test('F07-C2: mudar o preço não altera a receita das compras anteriores', async () => {
  const id = await publishedEvent();
  await storefrontBuy(id);
  await apiBuy(id);
  await settled(id);
  await edit(id, 5, '150,00');
  assert.equal(await panel(id), '2 / 0 / 0 / 3 / R$ 200,00 / 0');

  await apiBuy(id);
  await settled(id);
  assert.equal(await panel(id), '3 / 0 / 0 / 2 / R$ 350,00 / 0');
});

test('F07-C3: compra recusada não muda nenhum dos números', async () => {
  const id = await publishedEvent();
  await apiBuy(id);
  await settled(id);
  const before = await panel(id);

  await storefrontBuy(id, DECLINED);
  await apiBuy(id, DECLINED);
  await settled(id);
  assert.equal(await panel(id), before);
});

test('F07-C4: o painel só aparece para o dono', async () => {
  const id = await publishedEvent();
  const other = await loggedIn('organizador.b@catraca.local', 'catraca-b');
  for (const [client, status] of [
    [other, 404],
    [participant, 403],
    [createClient(ctx.app), 302],
  ] as const) {
    const response = await client.get(managementPath(id));
    assert.equal(response.statusCode, status);
    for (const label of LABELS) assert.ok(!response.body.includes(label), `${status}: ${label}`);
    if (status === 302) assert.match(String(response.headers.location), /^\/entrar/);
  }
});

test('F07-C4: vendas de um evento não contam no painel de outro', async () => {
  const sold = await publishedEvent();
  const idle = await publishedEvent();
  await apiBuy(sold);
  await settled(sold);
  assert.equal(await panel(idle), '0 / 0 / 0 / 5 / R$ 0,00 / 0');
});

test('XF-11: mudar a lotação muda as vagas disponíveis', async () => {
  const id = await publishedEvent(5);
  await apiBuy(id);
  await apiBuy(id);
  await settled(id);
  assert.equal(await panel(id), '2 / 0 / 0 / 3 / R$ 200,00 / 0');
  await edit(id, 8);
  assert.equal(await panel(id), '2 / 0 / 0 / 6 / R$ 200,00 / 0');
  await edit(id, 2);
  assert.equal(await panel(id), '2 / 0 / 0 / 0 / R$ 200,00 / 0');
});

for (const [criterion, buy] of [
  ['XF-12: a compra na vitrine', storefrontBuy],
  ['XF-13: a venda pela API', apiBuy],
] as const) {
  test(`${criterion} aparece pendente e depois confirmada`, async () => {
    const id = await publishedEvent();
    await buy(id);
    assert.equal(await panel(id), '0 / 1 / 0 / 4 / R$ 0,00 / 0');
    await settled(id);
    assert.equal(await panel(id), '1 / 0 / 0 / 4 / R$ 100,00 / 0');
  });
}

test('XF-14: a entrada soma um em Check-ins, uma vez só', async () => {
  const id = await publishedEvent();
  await apiBuy(id);
  await storefrontBuy(id);
  await settled(id);
  const [code] = await codesOf(id);
  for (let attempt = 0; attempt < 2; attempt++) {
    await checkIn(id, code);
    assert.equal(await panel(id), '2 / 0 / 1 / 3 / R$ 200,00 / 0');
  }
});

test('XF-15: depois do cancelamento só os estornados contam, mesmo quem já entrou', async () => {
  const id = await publishedEvent();
  await apiBuy(id);
  await storefrontBuy(id);
  await settled(id);
  const [code] = await codesOf(id);
  await checkIn(id, code);
  await apiBuy(id, SLOW);
  assert.equal(await panel(id), '2 / 1 / 1 / 2 / R$ 200,00 / 0');

  await owner.post(`${managementPath(id)}/cancelar`);
  const cancelled = '0 / 0 / 0 / 0 / R$ 0,00 / 2';
  assert.equal(await panel(id), cancelled);
  // A resposta do pendente chega depois do cancelamento e não muda nada.
  await settled(id);
  assert.equal(await panel(id), cancelled);
});
