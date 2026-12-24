import type { Db } from '../../db.ts';
import type { EventRow } from '../events/events.ts';
import { availableSeats } from '../purchases/seats.ts';

export type Dashboard = {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
};

type Totals = Omit<Dashboard, 'availableSeats' | 'revenueCents'> & { revenueCents: string };

/**
 * Os números saem dos ingressos a cada leitura, num comando só: em comandos separados uma
 * venda no meio faria um contradizer o outro.
 */
export async function loadDashboard(
  db: Db,
  event: Pick<EventRow, 'id' | 'capacity' | 'status'>,
): Promise<Dashboard> {
  // O cancelamento mantém `checked_in_at` como histórico: entrada só conta se confirmado.
  // A soma fica em bigint, que o driver entrega como texto: em int ela estouraria.
  const { rows } = await db.query<Totals>(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL)::int
              AS "checkedIn",
            count(*) FILTER (WHERE status = 'refunded')::int AS refunded,
            coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS "revenueCents"
       FROM tickets
      WHERE event_id = $1`,
    [event.id],
  );
  // Agregado sem GROUP BY devolve sempre uma linha.
  const totals = rows[0] as Totals;
  return {
    ...totals,
    revenueCents: Number(totals.revenueCents),
    availableSeats: availableSeats(event, totals.pending + totals.confirmed),
  };
}
