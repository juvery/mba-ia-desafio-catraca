import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildApp } from '../src/app.ts';
import { updateEvent } from '../src/features/events/events.ts';
import { createGateway, type Gateway } from '../src/features/purchases/gateway.ts';
import {
  availableSeats,
  countOccupiedSeats,
  findTicket,
  listEventsWithSeats,
  purchaseTicket,
} from '../src/features/purchases/purchases.ts';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

const CARD = '4000000000000001';
// Responde só daqui a uma hora: o ingresso fica pendente enquanto o teste olha.
const never: Gateway = {
  submit: () => ({ outcome: 'approved', respondAt: new Date(Date.now() + 3_600_000) }),
};

let events = 0;
async function newEvent(capacity = 5): Promise<string> {
  const id = `evt_teste_${++events}`;
  await ctx.pool.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, 'usr_seed_organizador_a', 'Rajada', 'Galpão', now() + interval '30 days', $2,
             10000, 'published')`,
    [id, capacity],
  );
  return id;
}

const buy = (eventId: string, cardNumber = CARD, gateway = never) =>
  purchaseTicket(ctx.pool, gateway, {
    eventId,
    cardNumber,
    buyerEmail: 'alguem@exemplo.com',
    participantId: null,
    channel: 'partner',
  });

const count = async (eventId: string) =>
  (await ctx.pool.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]))
    .rows[0].n as number;

test('F03-C6: 30 compras simultâneas em lotação 5 vendem exatamente 5, em 10 eventos', async () => {
  const sold: number[] = [];
  for (let round = 0; round < 10; round++) {
    const id = await newEvent(5);
    const results = await Promise.all(Array.from({ length: 30 }, () => buy(id)));
    const refused = results.filter((result) => !result.ok && result.error === 'sold_out');
    sold.push(await count(id));
    assert.equal(results.filter((result) => result.ok).length + refused.length, 30);
  }
  assert.deepEqual(sold, Array(10).fill(5));
});

test('F03-C4: cartão sem exatamente 16 dígitos não cria ingresso', async () => {
  const id = await newEvent();
  const invalid = [
    '',
    '123',
    `${CARD}1`,
    '4000-0000-0000-0001',
    '400000000000000a',
    ` ${CARD}`,
    `${CARD}\n`,
  ];
  for (const card of invalid) {
    assert.deepEqual(await buy(id, card), { ok: false, error: 'invalid_card' }, card);
  }
  assert.equal(await count(id), 0);
});

test('o ingresso guarda o preço do momento e só o final do cartão', async () => {
  const id = await newEvent();
  const result = await buy(id, '4111111111110003');
  assert.ok(result.ok);
  const { ticket } = result;
  assert.equal(ticket.status, 'pending');
  assert.equal(ticket.priceCents, 10_000);
  assert.equal(ticket.checkedInAt, null);
  assert.match(ticket.code, /^[A-HJ-NP-Y2-9]{8}$/);
  assert.deepEqual(await findTicket(ctx.pool, ticket.id), ticket);
  assert.equal(await findTicket(ctx.pool, 'tkt_\0'), null);
  const stored = await ctx.pool.query(
    `SELECT row_to_json(t)::text || row_to_json(p)::text AS dump
       FROM tickets t JOIN payments p ON p.ticket_id = t.id WHERE t.id = $1`,
    [ticket.id],
  );
  assert.match(stored.rows[0].dump, /"card_last4":"0003"/);
  assert.doesNotMatch(stored.rows[0].dump, /4111111111110003/);
});

test('F03-C7: código repetido gera outro, sem falhar a compra', async (t) => {
  const id = await newEvent();
  // Os 16 primeiros sorteios dão o mesmo código duas vezes.
  let draws = 0;
  t.mock.method(crypto, 'randomInt', () => (draws++ < 16 ? 0 : 1));
  syncBuiltinESMExports();
  try {
    const first = await buy(id);
    const second = await buy(id);
    assert.ok(first.ok && second.ok);
    assert.equal(first.ticket.code, 'AAAAAAAA');
    assert.equal(second.ticket.code, 'BBBBBBBB');
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('XF-03: só evento publicado vende', async () => {
  const id = await newEvent();
  for (const status of ['draft', 'cancelled']) {
    await ctx.pool.query('UPDATE events SET status = $2 WHERE id = $1', [id, status]);
    assert.deepEqual(await buy(id), { ok: false, error: 'event_not_available' }, status);
  }
  assert.deepEqual(await buy('evt_nao_existe'), { ok: false, error: 'event_not_available' });
  assert.equal(await count(id), 0);
});

test('só pendentes e confirmados ocupam vaga', async () => {
  const id = await newEvent(5);
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    const result = await buy(id);
    assert.ok(result.ok);
    await ctx.pool.query('UPDATE tickets SET status = $2 WHERE id = $1', [
      result.ticket.id,
      status,
    ]);
  }
  assert.equal(await countOccupiedSeats(ctx.pool, id), 2);
  const listed = (await listEventsWithSeats(ctx.pool)).find((event) => event.id === id);
  assert.equal(listed?.availableSeats, 3);
  assert.equal(availableSeats({ capacity: 1, status: 'published' }, 2), 0);
  assert.equal(availableSeats({ capacity: 5, status: 'cancelled' }, 0), 0);
});

const status = async (ticketId: string) => (await findTicket(ctx.pool, ticketId))?.status;

/** Sonda até a condição valer, com limite. */
async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt++) {
    if (await condition()) return;
    await sleep(10);
  }
  assert.fail('a condição não se cumpriu em 5 s');
}

const processed = async (ticketId: string) =>
  (await ctx.pool.query('SELECT processed_at FROM payments WHERE ticket_id = $1', [ticketId]))
    .rows[0].processed_at !== null;

async function bought(eventId: string, card: string, gateway: Gateway): Promise<string> {
  const result = await buy(eventId, card, gateway);
  assert.ok(result.ok);
  return result.ticket.id;
}

test('F03-C2 e C3: o worker confirma ou recusa conforme o cartão, e a recusa libera a vaga', async () => {
  const id = await newEvent(5);
  const gateway = createGateway(ctx.config.gateway);
  const cases = [
    ['4000000000000001', 'confirmed'],
    ['4000000000000002', 'declined'],
    ['4000000000000003', 'confirmed'],
    ['4000000000000004', 'declined'],
    ['4000000000009999', 'declined'],
  ] as const;
  const tickets: string[] = [];
  for (const [card] of cases) tickets.push(await bought(id, card, gateway));
  assert.equal(await countOccupiedSeats(ctx.pool, id), 5);
  await until(async () => (await Promise.all(tickets.map(processed))).every(Boolean));
  assert.deepEqual(
    await Promise.all(tickets.map(status)),
    cases.map(([, expected]) => expected),
  );
  assert.equal(await countOccupiedSeats(ctx.pool, id), 2);
});

test('resposta que chega depois de o ingresso sair de pendente não muda nada', async () => {
  const id = await newEvent();
  const later: Gateway = {
    submit: () => ({ outcome: 'approved', respondAt: new Date(Date.now() + 300) }),
  };
  const ticket = await bought(id, CARD, later);
  await ctx.pool.query("UPDATE tickets SET status = 'cancelled' WHERE id = $1", [ticket]);
  await until(() => processed(ticket));
  assert.equal(await status(ticket), 'cancelled');
});

const edit = (eventId: string, capacity: string, price = '100,00') =>
  updateEvent(ctx.pool, eventId, {
    name: 'Rajada',
    venue: 'Galpão',
    startsAt: '2099-01-01T20:00',
    capacity,
    price,
  });

test('XF-04: a lotação não fica abaixo das vagas ocupadas, e o preço novo só vale depois', async () => {
  const id = await newEvent(3);
  const first = await bought(id, CARD, never);
  const second = await bought(id, CARD, never);
  await ctx.pool.query("UPDATE tickets SET status = 'confirmed' WHERE id = $1", [first]);
  const refused = await edit(id, '1');
  assert.ok(!refused.ok && refused.status === 422);
  assert.match(refused.errors.join(), /vagas ocupadas \(2\)/);
  assert.equal((await edit(id, '2')).ok, true);
  assert.deepEqual(await buy(id), { ok: false, error: 'sold_out' });
  assert.equal((await edit(id, '4', '150,00')).ok, true);
  const third = await bought(id, CARD, never);
  const prices = await Promise.all([first, second, third].map((t) => findTicket(ctx.pool, t)));
  assert.deepEqual(
    prices.map((ticket) => ticket?.priceCents),
    [10_000, 10_000, 15_000],
  );
});

test('XF-04: edição e compra simultâneas nunca deixam a lotação abaixo das ocupadas', async () => {
  for (let round = 0; round < 10; round++) {
    const id = await newEvent(5);
    await Promise.all([...Array.from({ length: 8 }, () => buy(id)), edit(id, '2')]);
    const { rows } = await ctx.pool.query('SELECT capacity FROM events WHERE id = $1', [id]);
    assert.ok((await count(id)) <= rows[0].capacity, `rodada ${round}`);
  }
});

test('F03-C8: pagamento pendente é resolvido depois de reiniciar a aplicação', async (t) => {
  // Para a aplicação sem apagar o banco: só assim nenhum worker está de pé.
  await ctx.app.close();
  const id = await newEvent();
  const now: Gateway = { submit: () => ({ outcome: 'approved', respondAt: new Date() }) };
  const ticket = await bought(id, CARD, now);
  await sleep(100);
  assert.equal(await status(ticket), 'pending');

  const restarted = await buildApp({ pool: ctx.pool, config: ctx.config });
  t.after(() => restarted.close());
  await restarted.ready();
  await until(async () => (await status(ticket)) === 'confirmed');
});
