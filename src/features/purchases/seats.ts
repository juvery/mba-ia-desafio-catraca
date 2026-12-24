// Separado de `purchases.ts` porque a edição do evento também conta vagas, e a compra
// importa o evento: juntos, os dois módulos se importariam em círculo.
import type { Db } from '../../db.ts';
import type { EventRow } from '../events/events.ts';

/**
 * Vagas ocupadas: pendentes mais confirmados. Quem decide com este número trava o evento
 * antes, em outro comando; no mesmo comando que espera a trava a contagem lê dado velho.
 */
export async function countOccupiedSeats(db: Db, eventId: string): Promise<number> {
  const { rows } = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM tickets
      WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0]?.total ?? 0;
}

export function availableSeats(
  event: Pick<EventRow, 'capacity' | 'status'>,
  occupied: number,
): number {
  return event.status === 'cancelled' ? 0 : Math.max(0, event.capacity - occupied);
}
