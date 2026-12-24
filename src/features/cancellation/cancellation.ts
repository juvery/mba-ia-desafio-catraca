import type { Pool } from '../../db.ts';
import { type ChangeResult, refuse, withLockedEvent } from '../events/events.ts';

/** Cancela o evento publicado e dá destino aos ingressos na mesma transação. Não tem volta. */
export function cancelEvent(pool: Pool, id: string): Promise<ChangeResult> {
  return withLockedEvent(pool, id, async (tx, event) => {
    if (event.status === 'draft') {
      return refuse(409, ['Um evento em rascunho não pode ser cancelado.'], event);
    }
    if (event.status === 'cancelled') {
      return refuse(409, ['Este evento já foi cancelado.'], event);
    }
    await tx.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [
      id,
    ]);
    // Um comando só, sobre a própria linha: se o worker acabou de confirmar um pendente, o
    // Postgres espera, relê a linha e a estorna. Dois comandos deixariam o ingresso escapar.
    await tx.query(
      `UPDATE tickets
          SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [id],
    );
    return { ok: true };
  });
}
