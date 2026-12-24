import { type Pool, withTransaction } from '../../db.ts';
import type { Outcome } from './gateway.ts';

export type PaymentWorker = { stop(): Promise<void> };

/**
 * Aplica um pagamento vencido, se houver. Um por transação: segurar vários ingressos ao mesmo
 * tempo poderia travar em círculo com o cancelamento, que atualiza todos os do evento.
 */
function applyNextPayment(pool: Pool): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ ticketId: string; outcome: Outcome }>(
      `SELECT ticket_id AS "ticketId", outcome FROM payments
        WHERE processed_at IS NULL AND respond_at <= $1
        ORDER BY respond_at
        LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [new Date()],
    );
    const due = rows[0];
    if (!due) return false;
    // A condição faz a resposta atrasada não desfazer um cancelamento.
    await tx.query("UPDATE tickets SET status = $2 WHERE id = $1 AND status = 'pending'", [
      due.ticketId,
      due.outcome === 'approved' ? 'confirmed' : 'declined',
    ]);
    await tx.query('UPDATE payments SET processed_at = now() WHERE ticket_id = $1', [due.ticketId]);
    return true;
  });
}

/**
 * Procura pagamentos vencidos a cada `pollMs`. A próxima volta só é marcada quando a atual
 * termina. O que venceu com a aplicação parada está no banco e é resolvido na primeira volta.
 */
export function startPaymentWorker(pool: Pool, pollMs: number): PaymentWorker {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();

  async function drain(): Promise<void> {
    try {
      while (!stopped && (await applyNextPayment(pool)));
    } catch (error) {
      console.error('Falha ao aplicar pagamentos:', (error as Error).message);
    }
    if (!stopped) schedule();
  }

  function schedule(): void {
    timer = setTimeout(() => {
      running = drain();
    }, pollMs);
  }

  schedule();
  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
