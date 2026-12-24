import { type Db, type Pool, type Tx, withTransaction } from '../../db.ts';
import { parseLocalDateTime } from '../../shared/dates.ts';
import { newId } from '../../shared/ids.ts';
import { parseReais } from '../../shared/money.ts';
import { countOccupiedSeats } from '../purchases/seats.ts';

export type EventStatus = 'draft' | 'published' | 'cancelled';
export type EventRow = {
  id: string;
  organizerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  cancelledAt: Date | null;
};
/** O que veio do formulário, ainda como texto. */
export type EventInput = {
  name: string;
  startsAt: string;
  venue: string;
  capacity: string;
  price: string;
};
type EventData = Pick<EventRow, 'name' | 'venue' | 'startsAt' | 'capacity' | 'priceCents'>;

export type CreateResult = { ok: true; id: string } | { ok: false; errors: string[] };
/** `event` é a linha lida sob a trava, para mostrar a página no estado atual. */
export type ChangeResult =
  { ok: true } | { ok: false; status: 409 | 422; errors: string[]; event: EventRow };

const MAX_TEXT = 200;
const MAX_CAPACITY = 1_000_000;

function parseCapacity(text: string): number | null {
  const capacity = /^\d{1,7}$/.test(text.trim()) ? Number(text) : 0;
  return capacity >= 1 && capacity <= MAX_CAPACITY ? capacity : null;
}

export function validateEvent(input: EventInput): { data: EventData } | { errors: string[] } {
  const name = input.name.trim();
  const venue = input.venue.trim();
  const startsAt = parseLocalDateTime(input.startsAt);
  const capacity = parseCapacity(input.capacity);
  const priceCents = parseReais(input.price);

  const errors: string[] = [];
  if (!name || name.length > MAX_TEXT) errors.push('Informe o nome, com até 200 caracteres.');
  if (!startsAt) errors.push('Informe uma data e hora de início válidas.');
  else if (startsAt.getTime() <= Date.now()) errors.push('O início precisa estar no futuro.');
  if (!venue || venue.length > MAX_TEXT) errors.push('Informe o local, com até 200 caracteres.');
  if (capacity === null) errors.push('A lotação precisa ser um número inteiro de 1 a 1.000.000.');
  if (priceCents === null) errors.push('Informe um preço de R$ 0,01 a R$ 1.000.000,00.');

  if (errors.length || !startsAt || capacity === null || priceCents === null) return { errors };
  return { data: { name, venue, startsAt, capacity, priceCents } };
}

const SELECT_EVENT = `
  SELECT id, organizer_id AS "organizerId", name, venue, starts_at AS "startsAt", capacity,
         price_cents AS "priceCents", status, cancelled_at AS "cancelledAt"
    FROM events`;

async function selectEvents(db: Db, clause: string, params: string[]): Promise<EventRow[]> {
  // O Postgres recusa o caractere nulo: um endereço com ele não é de evento nenhum.
  if (params.some((param) => param.includes('\0'))) return [];
  const { rows } = await db.query<EventRow>(`${SELECT_EVENT} ${clause}`, params);
  return rows;
}

export function listEventsOnSale(db: Db): Promise<EventRow[]> {
  return selectEvents(db, "WHERE status = 'published' ORDER BY starts_at, id", []);
}

export function listOwnedEvents(db: Db, organizerId: string): Promise<EventRow[]> {
  return selectEvents(db, 'WHERE organizer_id = $1 ORDER BY starts_at, id', [organizerId]);
}

export async function findEventOnSale(db: Db, id: string): Promise<EventRow | null> {
  const [event] = await selectEvents(db, "WHERE id = $1 AND status = 'published'", [id]);
  return event ?? null;
}

export async function findOwnedEvent(
  db: Db,
  id: string,
  organizerId: string,
): Promise<EventRow | null> {
  const [event] = await selectEvents(db, 'WHERE id = $1 AND organizer_id = $2', [id, organizerId]);
  return event ?? null;
}

/** Trava a linha do evento até o fim da transação. Vem antes de qualquer decisão sobre ele. */
export async function lockEvent(tx: Tx, id: string): Promise<EventRow | null> {
  const [event] = await selectEvents(tx, 'WHERE id = $1 FOR UPDATE', [id]);
  return event ?? null;
}

export async function createEvent(
  db: Db,
  organizerId: string,
  input: EventInput,
): Promise<CreateResult> {
  const checked = validateEvent(input);
  if ('errors' in checked) return { ok: false, errors: checked.errors };
  const { name, venue, startsAt, capacity, priceCents } = checked.data;
  const id = newId('evt_');
  await db.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, organizerId, name, venue, startsAt, capacity, priceCents],
  );
  return { ok: true, id };
}

/** O dono já foi conferido por quem chama, e não muda. */
export function withLockedEvent(
  pool: Pool,
  id: string,
  work: (tx: Tx, event: EventRow) => Promise<ChangeResult>,
): Promise<ChangeResult> {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, id);
    if (!event) throw new Error(`Evento ${id} não encontrado.`);
    return work(tx, event);
  });
}

export function refuse(status: 409 | 422, errors: string[], event: EventRow): ChangeResult {
  return { ok: false, status, errors, event };
}

export function updateEvent(pool: Pool, id: string, input: EventInput): Promise<ChangeResult> {
  return withLockedEvent(pool, id, async (tx, event) => {
    if (event.status === 'cancelled') {
      return refuse(409, ['Este evento foi cancelado e não pode ser editado.'], event);
    }
    const checked = validateEvent(input);
    if ('errors' in checked) return refuse(422, checked.errors, event);
    const { name, venue, startsAt, capacity, priceCents } = checked.data;
    // A mesma trava da compra: ninguém ocupa vaga entre esta contagem e a gravação.
    const occupied = await countOccupiedSeats(tx, id);
    if (capacity < occupied) {
      const message = `A lotação não pode ficar abaixo das vagas ocupadas (${occupied}).`;
      return refuse(422, [message], event);
    }
    await tx.query(
      `UPDATE events SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6
        WHERE id = $1`,
      [id, name, venue, startsAt, capacity, priceCents],
    );
    return { ok: true };
  });
}

export function publishEvent(pool: Pool, id: string): Promise<ChangeResult> {
  return withLockedEvent(pool, id, async (tx, event) => {
    if (event.status === 'published') {
      return refuse(409, ['Este evento já está publicado.'], event);
    }
    if (event.status === 'cancelled') {
      return refuse(409, ['Este evento foi cancelado e não pode ser publicado.'], event);
    }
    await tx.query("UPDATE events SET status = 'published' WHERE id = $1", [id]);
    return { ok: true };
  });
}
