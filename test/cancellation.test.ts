import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { cancelEvent } from '../src/features/cancellation/cancellation.ts';
import type { Gateway } from '../src/features/purchases/gateway.ts';
import { purchaseTicket } from '../src/features/purchases/purchases.ts';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

let serial = 0;
async function newEvent(status = 'published', capacity = 50): Promise<string> {
  const id = `evt_cancelamento_${++serial}`;
  await ctx.pool.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, 'usr_seed_organizador_a', 'Sarau', 'Galpão', now() + interval '30 days', $2,
             10000, $3)`,
    [id, capacity, status],
  );
  return id;
}

async function newTicket(eventId: string, status: string, checkedIn = false): Promise<string> {
  const id = `tkt_cancelamento_${++serial}`;
  await ctx.pool.query(
    `INSERT INTO tickets
       (id, event_id, buyer_email, channel, code, price_cents, status, checked_in_at)
     VALUES ($1, $2, 'alguem@exemplo.com', 'partner', $1, 10000, $3,
             CASE WHEN $4 THEN now() END)`,
    [id, eventId, status, checkedIn],
  );
  return id;
}

const statuses = async (eventId: string) =>
  (
    await ctx.pool.query(
      'SELECT status, checked_in_at IS NOT NULL AS entered FROM tickets WHERE event_id = $1 ORDER BY id',
      [eventId],
    )
  ).rows.map((row) => `${row.status}${row.entered ? ' com entrada' : ''}`);

const eventRow = async (id: string) =>
  (await ctx.pool.query('SELECT * FROM events WHERE id = $1', [id])).rows[0];

test('F06-C3: cada status de ingresso tem um destino, e outro evento não é tocado', async () => {
  const id = await newEvent();
  const other = await newEvent();
  for (const event of [id, other]) {
    await newTicket(event, 'confirmed');
    await newTicket(event, 'confirmed', true);
    await newTicket(event, 'pending');
    await newTicket(event, 'declined');
    await newTicket(event, 'cancelled');
    await newTicket(event, 'refunded');
  }
  const untouched = await statuses(other);

  assert.deepEqual(await cancelEvent(ctx.pool, id), { ok: true });

  assert.deepEqual(await statuses(id), [
    'refunded',
    'refunded com entrada',
    'cancelled',
    'declined',
    'cancelled',
    'refunded',
  ]);
  assert.deepEqual(await statuses(other), untouched);
  const event = await eventRow(id);
  assert.equal(event.status, 'cancelled');
  assert.ok(event.cancelled_at);
});

test('F06-C1 e C2: rascunho e cancelado são recusados sem mudar o evento', async () => {
  const draft = await newEvent('draft');
  const cancelled = await newEvent();
  await cancelEvent(ctx.pool, cancelled);
  for (const id of [draft, cancelled]) {
    const before = await eventRow(id);
    const result = await cancelEvent(ctx.pool, id);
    assert.ok(!result.ok && result.status === 409);
    assert.deepEqual(await eventRow(id), before);
  }
});

/** Responde dentro de `spreadMs`, aprovando os finais ímpares. */
const spread = (spreadMs: number): Gateway => ({
  submit: (cardNumber) => ({
    outcome: Number(cardNumber.at(-1)) % 2 ? 'approved' : 'declined',
    respondAt: new Date(Date.now() + Math.random() * spreadMs),
  }),
});

const buy = (eventId: string, gateway: Gateway, last = 1) =>
  purchaseTicket(ctx.pool, gateway, {
    eventId,
    cardNumber: `400000000000000${last}`,
    buyerEmail: 'alguem@exemplo.com',
    participantId: null,
    channel: 'partner',
  });

/** Sonda até a condição valer, com limite. */
async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt++) {
    if (await condition()) return;
    await sleep(10);
  }
  assert.fail('a condição não se cumpriu em 5 s');
}

const unprocessed = async () =>
  (await ctx.pool.query('SELECT count(*)::int AS n FROM payments WHERE processed_at IS NULL'))
    .rows[0].n as number;

const ticketStatuses = async (eventId: string): Promise<string[]> =>
  (await ctx.pool.query('SELECT status FROM tickets WHERE event_id = $1', [eventId])).rows.map(
    (row) => row.status,
  );

test('F06-C4: cancelamento no meio das respostas do gateway, em 10 rodadas', async (t) => {
  // O worker só registra a falha: sem olhar o log, um impasse passaria despercebido.
  const errors = t.mock.method(console, 'error', () => undefined);
  const seen = new Set<string>();
  for (let round = 0; round < 10; round++) {
    const id = await newEvent();
    const gateway = spread(200);
    await Promise.all(Array.from({ length: 40 }, (_, n) => buy(id, gateway, n % 4)));
    await sleep(round * 10);
    assert.deepEqual(await cancelEvent(ctx.pool, id), { ok: true });
    const atCancel = await ticketStatuses(id);
    await until(async () => (await unprocessed()) === 0);
    const final = await ticketStatuses(id);
    assert.deepEqual(final, atCancel, `rodada ${round}: resposta tardia mudou um ingresso`);
    assert.ok(!final.includes('pending') && !final.includes('confirmed'), `rodada ${round}`);
    for (const status of final) seen.add(status);
  }
  // Prova de que houve resposta antes e depois do cancelamento.
  assert.ok(seen.has('refunded') && seen.has('cancelled'), [...seen].join());
  assert.equal(errors.mock.callCount(), 0);
});

test('XF-10: 30 compras disputando com o cancelamento, em 5 eventos', async (t) => {
  const errors = t.mock.method(console, 'error', () => undefined);
  let sold = 0;
  let refused = 0;
  for (let round = 0; round < 5; round++) {
    const id = await newEvent('published', 50);
    const gateway = spread(50);
    const buyer = (_: unknown, n: number) => buy(id, gateway, n % 4);
    // O pool atende na ordem dos pedidos: o cancelamento entra entre as compras.
    const before = 5 + round * 5;
    const first = Array.from({ length: before }, buyer);
    const cancel = cancelEvent(ctx.pool, id);
    const rest = Array.from({ length: 30 - before }, buyer);
    const results = await Promise.all([...first, ...rest]);
    assert.deepEqual(await cancel, { ok: true });
    await until(async () => (await unprocessed()) === 0);

    const final = await ticketStatuses(id);
    const ok = results.filter((result) => result.ok).length;
    assert.equal(final.length, ok, `rodada ${round}`);
    assert.ok(
      final.every((status) => ['cancelled', 'refunded', 'declined'].includes(status)),
      `rodada ${round}: ${final.join()}`,
    );
    for (const result of results) {
      if (!result.ok) assert.equal(result.error, 'event_not_available');
    }
    sold += ok;
    refused += results.length - ok;
  }
  // Houve compra antes e depois do cancelamento.
  assert.ok(sold > 0 && refused > 0, `vendidas ${sold}, recusadas ${refused}`);
  assert.equal(errors.mock.callCount(), 0);
});

test('F06-C3: pagamento aprovado enquanto o cancelamento espera a linha é estornado', async (t) => {
  const id = await newEvent();
  const ticket = await newTicket(id, 'pending');
  const worker = await ctx.pool.connect();
  t.after(() => worker.release());
  await worker.query('BEGIN');
  await worker.query("UPDATE tickets SET status = 'confirmed' WHERE id = $1", [ticket]);

  const cancel = cancelEvent(ctx.pool, id);
  await until(async () => {
    const { rowCount } = await ctx.pool.query(
      `SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    return rowCount === 1;
  });
  await worker.query('COMMIT');

  assert.deepEqual(await cancel, { ok: true });
  assert.deepEqual(await ticketStatuses(id), ['refunded']);
});
