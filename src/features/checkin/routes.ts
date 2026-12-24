import type { FastifyInstance } from 'fastify';
import type { Pool } from '../../db.ts';
import { field } from '../../http/form.ts';
import { html } from '../../http/html.ts';
import { requireOrganizer, setFlash } from '../accounts/session.ts';
import { loadOwnedEvent, ownedEvent } from '../events/management.ts';
import { CHECK_IN_MESSAGES, checkIn } from './checkin.ts';

export function registerCheckInRoutes(pages: FastifyInstance, pool: Pool): void {
  pages.managementSections.push({
    id: 'check-in',
    order: 40,
    async render({ event }) {
      if (event.status === 'cancelled') {
        return html`<h2>Check-in</h2><p>${CHECK_IN_MESSAGES.event_cancelled}</p>`;
      }
      return html`<h2>Check-in</h2>
        <form method="post" action="/organizador/eventos/${event.id}/check-in">
          <label>Código do ingresso <input name="code" autocomplete="off" autocapitalize="characters"></label>
          <button>Validar entrada</button>
        </form>`;
    },
  });

  const owner = { preHandler: [requireOrganizer, loadOwnedEvent] };
  pages.post('/organizador/eventos/:id/check-in', owner, async (request, reply) => {
    const event = ownedEvent(request);
    const result = await checkIn(pool, { event, code: field(request.body, 'code') });
    // Redireciona para que recarregar a página não refaça o check-in.
    await setFlash(request, CHECK_IN_MESSAGES[result]);
    return reply.redirect(`/organizador/eventos/${event.id}`);
  });
}
