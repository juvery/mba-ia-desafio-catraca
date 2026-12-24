import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { loadDashboard } from '../src/features/dashboard/dashboard.ts';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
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
