import type { FastifyInstance } from 'fastify';
import type { Pool } from '../../db.ts';
import { field } from '../../http/form.ts';
import { html } from '../../http/html.ts';
import { redirectWithNotice, requireOrganizer } from '../accounts/session.ts';
import { loadOwnedEvent, ownedEvent } from '../events/management.ts';
import { CHECK_IN_MESSAGES, checkIn, normalizeCode } from './checkin.ts';

const MAX_SHOWN = 40;

/** Corta por caractere, para não partir um par substituto ao meio. */
function conferredCode(code: string): string {
  return `Código conferido: ${Array.from(code).slice(0, MAX_SHOWN).join('') || '(vazio)'}`;
}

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
    const code = normalizeCode(field(request.body, 'code'));
    const result = await checkIn(pool, { event, code });
    // Redireciona para que recarregar a página não refaça o check-in.
    return redirectWithNotice(request, reply, {
      path: `/organizador/eventos/${event.id}`,
      message: CHECK_IN_MESSAGES[result],
      detail: conferredCode(code),
    });
  });
}
