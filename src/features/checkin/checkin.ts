import { type Pool, type Tx, withTransaction } from '../../db.ts';
import { type EventRow, lockEvent } from '../events/events.ts';
import type { TicketStatus } from '../purchases/purchases.ts';

export const CHECK_IN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  event_cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  already_used: 'Ingresso já utilizado',
  admitted: 'Entrada liberada',
} as const;

export type CheckInResult = keyof typeof CHECK_IN_MESSAGES;

type CheckIn = { event: Pick<EventRow, 'id'>; code: string };
type LockedTicket = { id: string; status: TicketStatus; checkedInAt: Date | null };

async function lockTicket(tx: Tx, eventId: string, code: string): Promise<LockedTicket | null> {
  const { rows } = await tx.query<LockedTicket>(
    `SELECT id, status, checked_in_at AS "checkedInAt" FROM tickets
      WHERE event_id = $1 AND code = $2 FOR UPDATE`,
    [eventId, code],
  );
  return rows[0] ?? null;
}

/** O Postgres não aceita o caractere nulo em texto. */
export function normalizeCode(code: string): string {
  return code.replaceAll('\0', '').trim().toUpperCase();
}

/** A ordem das recusas é a da regra: vale a primeira que se aplica. */
export function checkIn(pool: Pool, { event, code }: CheckIn): Promise<CheckInResult> {
  const normalized = normalizeCode(code);
  return withTransaction(pool, async (tx): Promise<CheckInResult> => {
    // Evento antes do ingresso. O estado vale o lido aqui, depois da trava, não o da página.
    const locked = await lockEvent(tx, event.id);
    const ticket = await lockTicket(tx, event.id, normalized);
    if (!ticket) return 'invalid';
    if (locked?.status === 'cancelled') return 'event_cancelled';
    if (ticket.status !== 'confirmed') return 'not_confirmed';
    if (ticket.checkedInAt) return 'already_used';
    await tx.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [ticket.id]);
    return 'admitted';
  });
}
