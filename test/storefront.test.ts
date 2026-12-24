import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createTestApp, type TestApp } from './support/app.ts';
import { type Client, createClient } from './support/client.ts';

let ctx: TestApp;
let organizer: Client;
let participant: Client;
before(async () => {
  // Resposta rápida folgada: dá tempo de ver "pendente" antes de ela valer.
  // E a lenta não vence durante o arquivo, então o pendente não depende do relógio.
  ctx = await createTestApp({ GATEWAY_FAST_MS: '1000-1100', GATEWAY_SLOW_MS: '60000-60000' });
  organizer = createClient(ctx.app);
  await organizer.login('organizador.a@catraca.local', 'catraca-a');
  participant = createClient(ctx.app);
  await participant.login('participante@catraca.local', 'catraca-p');
});
after(() => ctx.close());

const CARD = '4000000000000001';
const SLOW_CARD = '4000000000000003';

function form(capacity: string, name = 'Sarau') {
  return { name, startsAt: '2099-05-01T20:00', venue: 'Galpão', capacity, price: '100,00' };
}

async function createEvent(capacity = '5', name?: string): Promise<string> {
  const response = await organizer.post('/organizador/eventos', form(capacity, name));
  return String(response.headers.location).split('/').at(-1) as string;
}

async function publishedEvent(capacity = '5', name?: string): Promise<string> {
  const id = await createEvent(capacity, name);
  await organizer.post(`/organizador/eventos/${id}/publicar`);
  return id;
}

async function newParticipant(email: string): Promise<Client> {
  const user = createClient(ctx.app);
  await user.post('/cadastro', { name: 'Pessoa', email, password: 'segredo-1' });
  return user;
}

const buy = (client: Client, id: string, cardNumber = CARD) =>
  client.post(`/eventos/${id}/comprar`, { cardNumber });

const tickets = async (id: string) =>
  (await ctx.pool.query('SELECT * FROM tickets WHERE event_id = $1 ORDER BY created_at', [id]))
    .rows;

test('F03-C1: a compra responde sem esperar o gateway, e o pendente ocupa vaga', async () => {
  const id = await publishedEvent('2', 'Lento');
  const started = Date.now();
  const response = await buy(participant, id, ` ${SLOW_CARD} `);
  assert.ok(Date.now() - started < 2000);
  assert.equal(response.headers.location, '/meus-ingressos');
  const mine = (await participant.get('/meus-ingressos')).body;
  assert.match(mine, /Lento/);
  assert.match(mine, /<td>pendente<\/td>/);
  assert.ok(mine.includes((await tickets(id))[0].code));
  assert.match((await participant.get(`/eventos/${id}`)).body, /Vagas disponíveis: 1</);
});

test('F03-C2: a tela passa de pendente para confirmado ou recusado', async () => {
  const user = await newParticipant('status@exemplo.com');
  const id = await publishedEvent();
  await buy(user, id, CARD);
  await buy(user, id, '4000000000000002');
  assert.equal((await user.get('/meus-ingressos')).body.match(/>pendente</g)?.length, 2);
  let body = '';
  for (let attempt = 0; attempt < 300; attempt++) {
    body = (await user.get('/meus-ingressos')).body;
    if (!body.includes('>pendente<')) break;
    await sleep(20);
  }
  assert.match(body, /<td>confirmado<\/td>/);
  assert.match(body, /<td>recusado<\/td>/);
  // Do mais novo para o mais antigo.
  assert.ok(body.indexOf('>recusado<') < body.indexOf('>confirmado<'));
});

test('F03-C4: cartão inválido responde 422, sem ingresso e sem devolver o número', async () => {
  const id = await publishedEvent();
  const invalid = ['123', `${CARD}7`, '4000-0000-0000-0001', 'abcdefghijklmnop', ''];
  for (const card of invalid) {
    const response = await buy(participant, id, card);
    assert.equal(response.statusCode, 422, card);
    assert.match(response.body, /16 dígitos/);
    if (card) assert.ok(!response.body.includes(card), card);
    assert.match(response.body, /name="cardNumber"/);
  }
  assert.equal((await tickets(id)).length, 0);
});

test('F03-C5: sem vaga, a página e o POST dizem Ingressos esgotados', async () => {
  const id = await publishedEvent('1', 'Lotado');
  assert.equal((await buy(participant, id, SLOW_CARD)).statusCode, 302);
  const visitor = createClient(ctx.app);
  for (const client of [visitor, participant, organizer]) {
    const { body } = await client.get(`/eventos/${id}`);
    assert.match(body, /Ingressos esgotados/);
    assert.doesNotMatch(body, /cardNumber|Entre para comprar|Vagas disponíveis/);
  }
  assert.match((await visitor.get('/')).body, />Lotado<[\s\S]*?Ingressos esgotados/);
  const response = await buy(participant, id);
  assert.equal(response.statusCode, 409);
  assert.match(response.body, /Ingressos esgotados/);
  assert.equal((await tickets(id)).length, 1);
});

test('F03-C6: 30 POSTs simultâneos em lotação 5 dão 5 redirecionamentos e 25 recusas', async () => {
  for (let round = 0; round < 3; round++) {
    const id = await publishedEvent('5');
    const responses = await Promise.all(Array.from({ length: 30 }, () => buy(participant, id)));
    const codes = responses.map((response) => response.statusCode).sort();
    assert.deepEqual(codes, [...Array(5).fill(302), ...Array(25).fill(409)], `rodada ${round}`);
    assert.equal((await tickets(id)).length, 5);
  }
});

test('F03-C7 e XF-02: cada um vê só os próprios ingressos', async () => {
  const first = await newParticipant('um@exemplo.com');
  const second = await newParticipant('dois@exemplo.com');
  const one = await publishedEvent('5', 'Só do um');
  const two = await publishedEvent('5', 'Só do dois');
  await buy(first, one);
  await buy(second, two);
  const [ticket] = await tickets(one);
  const { rows } = await ctx.pool.query("SELECT id FROM users WHERE email = 'um@exemplo.com'");
  assert.equal(ticket.participant_id, rows[0].id);
  assert.equal(ticket.buyer_email, 'um@exemplo.com');
  assert.equal(ticket.channel, 'storefront');
  const mine = (await first.get('/meus-ingressos')).body;
  assert.ok(mine.includes('Só do um') && mine.includes(ticket.code));
  assert.ok(!mine.includes('Só do dois'));
  assert.ok(!(await second.get('/meus-ingressos')).body.includes(ticket.code));
});

test('XF-02: visitante vai para o login sem next, e organizador não compra', async () => {
  const id = await publishedEvent();
  const visitor = createClient(ctx.app);
  const page = (await visitor.get(`/eventos/${id}`)).body;
  assert.ok(page.includes(`href="/entrar?next=%2Feventos%2F${id}"`));
  assert.doesNotMatch(page, /cardNumber/);
  const posted = await buy(visitor, id);
  assert.equal(posted.statusCode, 302);
  assert.equal(posted.headers.location, '/entrar');
  assert.equal((await buy(organizer, id)).statusCode, 403);
  const own = (await organizer.get(`/eventos/${id}`)).body;
  assert.match(own, /não compram/);
  assert.doesNotMatch(own, /cardNumber/);
  assert.equal(
    (await visitor.get('/meus-ingressos')).headers.location,
    '/entrar?next=%2Fmeus-ingressos',
  );
  assert.equal((await organizer.get('/meus-ingressos')).statusCode, 403);
  assert.equal((await tickets(id)).length, 0);
});

test('XF-03: rascunho e inexistente respondem 404, e publicado mostra as vagas', async () => {
  const id = await createEvent('7');
  for (const target of [id, 'evt_nao_existe', '%00']) {
    for (const card of [CARD, '123']) {
      assert.equal((await buy(participant, target, card)).statusCode, 404, target);
    }
  }
  assert.equal((await tickets(id)).length, 0);
  await organizer.post(`/organizador/eventos/${id}/publicar`);
  assert.match((await participant.get(`/eventos/${id}`)).body, /Vagas disponíveis: 7</);
  assert.equal((await buy(participant, id)).statusCode, 302);
});

test('XF-04: a gestão recusa lotação abaixo das ocupadas e diz quantas são', async () => {
  const id = await publishedEvent('3');
  await buy(participant, id, SLOW_CARD);
  await buy(participant, id, SLOW_CARD);
  const response = await organizer.post(`/organizador/eventos/${id}/editar`, form('1'));
  assert.equal(response.statusCode, 422);
  assert.match(response.body, /vagas ocupadas \(2\)/);
  assert.match(response.body, /name="capacity" value="1"/);
  const { rows } = await ctx.pool.query('SELECT capacity FROM events WHERE id = $1', [id]);
  assert.equal(rows[0].capacity, 3);
});
