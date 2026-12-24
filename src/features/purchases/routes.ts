import type { FastifyInstance } from 'fastify';
import type { Pool } from '../../db.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { formatDateTime } from '../../shared/dates.ts';
import { requireParticipant, sendPage } from '../accounts/session.ts';
import {
  listParticipantTickets,
  type ParticipantTicket,
  TICKET_STATUS_LABELS,
} from './purchases.ts';

function ticketList(tickets: ParticipantTicket[]): SafeHtml {
  if (!tickets.length) return html`<p>Você ainda não tem ingressos.</p>`;
  return html`<table>
    <thead><tr><th>Evento</th><th>Início</th><th>Status</th><th>Código</th></tr></thead>
    <tbody>${tickets.map(
      (ticket) => html`<tr>
        <td>${ticket.eventName}</td>
        <td>${formatDateTime(ticket.startsAt)}</td>
        <td>${TICKET_STATUS_LABELS[ticket.status]}</td>
        <td><code>${ticket.code}</code></td>
      </tr>`,
    )}</tbody>
  </table>`;
}

export function registerPurchaseRoutes(pages: FastifyInstance, pool: Pool): void {
  pages.get('/meus-ingressos', { preHandler: requireParticipant }, async (request, reply) => {
    const tickets = await listParticipantTickets(pool, request.user?.id ?? '');
    return sendPage(request, reply, { title: 'Meus ingressos', body: ticketList(tickets) });
  });
}
