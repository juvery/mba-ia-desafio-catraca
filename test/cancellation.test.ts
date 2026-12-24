import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cancelEvent } from '../src/features/cancellation/cancellation.ts';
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
