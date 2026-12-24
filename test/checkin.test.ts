import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { type CheckInResult, checkIn } from '../src/features/checkin/checkin.ts';
import type { Gateway } from '../src/features/purchases/gateway.ts';
import {
  findTicket,
  purchaseTicket,
  type TicketRow,
  type TicketStatus,
} from '../src/features/purchases/purchases.ts';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

// Responde só daqui a uma hora: o status é o que o teste gravar.
const never: Gateway = {
  submit: () => ({ outcome: 'approved', respondAt: new Date(Date.now() + 3_600_000) }),
};

let events = 0;
async function newEvent(): Promise<string> {
  const id = `evt_checkin_${++events}`;
  await ctx.pool.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, 'usr_seed_organizador_a', 'Porta', 'Galpão', now() + interval '30 days', 100,
             10000, 'published')`,
    [id],
  );
  return id;
}

async function newTicket(eventId: string, status: TicketStatus = 'confirmed'): Promise<TicketRow> {
  const result = await purchaseTicket(ctx.pool, never, {
    eventId,
    cardNumber: '4000000000000001',
    buyerEmail: 'alguem@exemplo.com',
    participantId: null,
    channel: 'partner',
  });
  assert.ok(result.ok);
  await ctx.pool.query('UPDATE tickets SET status = $2 WHERE id = $1', [result.ticket.id, status]);
  return result.ticket;
}

const cancelEvent = (id: string) =>
  ctx.pool.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [
    id,
  ]);

const attempt = (eventId: string, code: string): Promise<CheckInResult> =>
  checkIn(ctx.pool, { event: { id: eventId }, code });

const checkedInAt = async (ticket: TicketRow) =>
  (await findTicket(ctx.pool, ticket.id))?.checkedInAt?.getTime() ?? null;

test('F05-C1: código inexistente, vazio ou de outro evento é inválido', async () => {
  const id = await newEvent();
  const other = await newTicket(await newEvent());
  for (const code of ['ZZZZZZZZ', '', '   ', '\0', other.code]) {
    assert.equal(await attempt(id, code), 'invalid', JSON.stringify(code));
  }
  assert.equal(await checkedInAt(other), null);
});

test('F05-C3: só ingresso confirmado entra', async () => {
  const id = await newEvent();
  for (const status of ['pending', 'declined', 'cancelled', 'refunded'] as const) {
    const ticket = await newTicket(id, status);
    assert.equal(await attempt(id, ticket.code), 'not_confirmed', status);
    assert.equal(await checkedInAt(ticket), null, status);
  }
});

test('F05-C4: a entrada é liberada uma vez, com o código digitado de qualquer jeito', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  assert.equal(await attempt(id, `  ${ticket.code.toLowerCase()} `), 'admitted');
  const first = await checkedInAt(ticket);
  assert.notEqual(first, null);
  assert.equal(await attempt(id, ticket.code), 'already_used');
  assert.equal(await checkedInAt(ticket), first);
});

test('F05-C2: evento cancelado vence não confirmado e já utilizado, mas não o inválido', async () => {
  const id = await newEvent();
  const used = await newTicket(id);
  assert.equal(await attempt(id, used.code), 'admitted');
  const first = await checkedInAt(used);
  const confirmed = await newTicket(id);
  const declined = await newTicket(id, 'declined');
  await cancelEvent(id);

  for (const ticket of [confirmed, used, declined]) {
    assert.equal(await attempt(id, ticket.code), 'event_cancelled');
  }
  assert.equal(await checkedInAt(confirmed), null);
  assert.equal(await checkedInAt(declined), null);
  assert.equal(await checkedInAt(used), first);
  assert.equal(await attempt(id, 'ZZZZZZZZ'), 'invalid');
});

test('não confirmado vence já utilizado', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  assert.equal(await attempt(id, ticket.code), 'admitted');
  await ctx.pool.query("UPDATE tickets SET status = 'refunded' WHERE id = $1", [ticket.id]);
  assert.equal(await attempt(id, ticket.code), 'not_confirmed');
});

test('F05-C5: check-ins simultâneos do mesmo código liberam uma entrada, em 10 rodadas', async () => {
  const id = await newEvent();
  const admitted: number[] = [];
  for (let round = 0; round < 10; round++) {
    const { code } = await newTicket(id);
    const results = await Promise.all(Array.from({ length: 10 }, () => attempt(id, code)));
    admitted.push(results.filter((result) => result === 'admitted').length);
    assert.equal(results.filter((result) => result === 'already_used').length, 9);
  }
  assert.deepEqual(admitted, Array(10).fill(1));
});

/** Sonda até alguém neste banco estar parado numa trava, com limite. */
async function untilBlocked(): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    const { rowCount } = await ctx.pool.query(
      `SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rowCount) return;
    await sleep(10);
  }
  assert.fail('o check-in não esperou pela trava do evento');
}

test('check-in durante um cancelamento espera e lê o estado novo do evento', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  const cancelling = await ctx.pool.connect();
  let waiting: Promise<CheckInResult>;
  try {
    await cancelling.query('BEGIN');
    await cancelling.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [id]);
    waiting = attempt(id, ticket.code);
    await untilBlocked();
    await cancelling.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
    await cancelling.query('COMMIT');
  } finally {
    cancelling.release(true);
  }
  assert.equal(await waiting, 'event_cancelled');
  assert.equal(await checkedInAt(ticket), null);
});
