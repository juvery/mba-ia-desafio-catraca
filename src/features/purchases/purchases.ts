import { randomInt } from 'node:crypto';
import { type Db, type Pool, type Tx, withTransaction } from '../../db.ts';
import { newId } from '../../shared/ids.ts';
import { type EventRow, listEventsOnSale, lockEvent } from '../events/events.ts';
import type { Gateway, GatewayResponse } from './gateway.ts';
import { availableSeats, countOccupiedSeats } from './seats.ts';

export { availableSeats, countOccupiedSeats };

export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type Channel = 'storefront' | 'partner';
export type TicketRow = {
  id: string;
  eventId: string;
  participantId: string | null;
  buyerEmail: string;
  channel: Channel;
  code: string;
  priceCents: number;
  status: TicketStatus;
  checkedInAt: Date | null;
  createdAt: Date;
};
export type Purchase = {
  eventId: string;
  buyerEmail: string;
  participantId: string | null;
  channel: Channel;
  cardNumber: string;
};
export type PurchaseResult =
  | { ok: true; ticket: TicketRow }
  | { ok: false; error: 'invalid_card' | 'event_not_available' | 'sold_out' };
export type ParticipantTicket = Pick<TicketRow, 'code' | 'status'> & {
  eventName: string;
  startsAt: Date;
};

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

const CARD = /^\d{16}$/;
// Sem os caracteres que se confundem na leitura: 0, O, 1, I.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXY23456789';
const CODE_LENGTH = 8;

function newCode(): string {
  const pick = () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return Array.from({ length: CODE_LENGTH }, pick).join('');
}

const TICKET_COLUMNS = `id, event_id AS "eventId", participant_id AS "participantId",
  buyer_email AS "buyerEmail", channel, code, price_cents AS "priceCents", status,
  checked_in_at AS "checkedInAt", created_at AS "createdAt"`;

async function insertTicket(tx: Tx, event: EventRow, purchase: Purchase): Promise<TicketRow> {
  // `ON CONFLICT` em vez de capturar o erro: um erro deixaria a transação abortada.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await tx.query<TicketRow>(
      `INSERT INTO tickets (id, event_id, participant_id, buyer_email, channel, code, price_cents)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (code) DO NOTHING
       RETURNING ${TICKET_COLUMNS}`,
      [
        newId('tkt_'),
        event.id,
        purchase.participantId,
        // O Postgres não aceita o caractere nulo em texto.
        purchase.buyerEmail.replaceAll('\0', ''),
        purchase.channel,
        newCode(),
        event.priceCents,
      ],
    );
    if (rows[0]) return rows[0];
  }
  throw new Error('Não foi possível gerar um código de ingresso livre.');
}

async function insertPayment(
  tx: Tx,
  ticketId: string,
  cardNumber: string,
  { outcome, respondAt }: GatewayResponse,
): Promise<void> {
  await tx.query(
    'INSERT INTO payments (ticket_id, card_last4, outcome, respond_at) VALUES ($1, $2, $3, $4)',
    [ticketId, cardNumber.slice(-4), outcome, respondAt],
  );
}

/** Única porta de compra, para qualquer canal. Não espera o gateway. */
export async function purchaseTicket(
  pool: Pool,
  gateway: Gateway,
  purchase: Purchase,
): Promise<PurchaseResult> {
  const { eventId, cardNumber } = purchase;
  if (!CARD.test(cardNumber)) return { ok: false, error: 'invalid_card' };

  return withTransaction(pool, async (tx): Promise<PurchaseResult> => {
    // As compras do mesmo evento entram em fila aqui; só depois se conta.
    const event = await lockEvent(tx, eventId);
    if (event?.status !== 'published') return { ok: false, error: 'event_not_available' };
    const occupied = await countOccupiedSeats(tx, eventId);
    if (availableSeats(event, occupied) === 0) return { ok: false, error: 'sold_out' };

    const ticket = await insertTicket(tx, event, purchase);
    await insertPayment(tx, ticket.id, cardNumber, gateway.submit(cardNumber));
    return { ok: true, ticket };
  });
}

export async function findTicket(db: Db, ticketId: string): Promise<TicketRow | null> {
  if (ticketId.includes('\0')) return null;
  const { rows } = await db.query<TicketRow>(
    `SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`,
    [ticketId],
  );
  return rows[0] ?? null;
}

/** Ingressos de um participante, do mais novo para o mais antigo. */
export async function listParticipantTickets(
  db: Db,
  participantId: string,
): Promise<ParticipantTicket[]> {
  const { rows } = await db.query<ParticipantTicket>(
    `SELECT t.code, t.status, e.name AS "eventName", e.starts_at AS "startsAt"
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.participant_id = $1
      ORDER BY t.created_at DESC, t.id DESC`,
    [participantId],
  );
  return rows;
}

/** Eventos à venda, cada um com as vagas disponíveis. */
export async function listEventsWithSeats(
  db: Db,
): Promise<(EventRow & { availableSeats: number })[]> {
  const events = await listEventsOnSale(db);
  const { rows } = await db.query<{ eventId: string; total: number }>(
    `SELECT event_id AS "eventId", count(*)::int AS total FROM tickets
      WHERE status IN ('pending', 'confirmed') AND event_id = ANY($1)
      GROUP BY event_id`,
    [events.map((event) => event.id)],
  );
  const occupied = new Map(rows.map((row) => [row.eventId, row.total]));
  return events.map((event) => ({
    ...event,
    availableSeats: availableSeats(event, occupied.get(event.id) ?? 0),
  }));
}
