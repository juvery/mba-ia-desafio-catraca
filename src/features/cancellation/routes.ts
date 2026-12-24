import type { FastifyInstance } from 'fastify';
import type { Pool } from '../../db.ts';
import { html } from '../../http/html.ts';
import { requireOrganizer, setFlash } from '../accounts/session.ts';
import {
  loadOwnedEvent,
  type ManagementSection,
  ownedEvent,
  renderManagement,
} from '../events/management.ts';
import { cancelEvent } from './cancellation.ts';

// `details` recolhe o botão atrás de um segundo clique, sem JavaScript.
const section: ManagementSection = {
  id: 'cancelamento',
  order: 90,
  async render({ event }) {
    if (event.status !== 'published') return null;
    return html`<h2>Cancelamento</h2>
      <details>
        <summary>Cancelar evento</summary>
        <p>O cancelamento não pode ser desfeito. Ingressos confirmados são estornados e
          pendentes são cancelados.</p>
        <form method="post" action="/organizador/eventos/${event.id}/cancelar">
          <button>Confirmar cancelamento</button>
        </form>
      </details>`;
  },
};

export function registerCancellationRoutes(pages: FastifyInstance, pool: Pool): void {
  pages.managementSections.push(section);

  const owner = { preHandler: [requireOrganizer, loadOwnedEvent] };
  pages.post('/organizador/eventos/:id/cancelar', owner, async (request, reply) => {
    const { id } = ownedEvent(request);
    const result = await cancelEvent(pool, id);
    if (!result.ok) {
      const { event, status, errors } = result;
      return renderManagement(request, reply, event, { status, errors });
    }
    await setFlash(request, 'O evento foi cancelado. Os ingressos confirmados foram estornados.');
    return reply.redirect(`/organizador/eventos/${id}`);
  });
}
