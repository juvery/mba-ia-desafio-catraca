import type { FastifyInstance } from 'fastify';
import type { Pool } from '../../db.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { formatDateTime } from '../../shared/dates.ts';
import { formatReais } from '../../shared/money.ts';
import { sendNotFound, sendPage } from '../accounts/session.ts';
import { type EventRow, findEventOnSale, listEventsOnSale } from './events.ts';

function showcase(events: EventRow[]): SafeHtml {
  if (!events.length) return html`<p>Nenhum evento à venda.</p>`;
  return html`<table>
    <thead><tr><th>Evento</th><th>Início</th><th>Local</th><th>Preço</th></tr></thead>
    <tbody>${events.map(
      (event) => html`<tr>
        <td><a href="/eventos/${event.id}">${event.name}</a></td>
        <td>${formatDateTime(event.startsAt)}</td>
        <td>${event.venue}</td>
        <td>${formatReais(event.priceCents)}</td>
      </tr>`,
    )}</tbody>
  </table>`;
}

export function registerPublicEventRoutes(pages: FastifyInstance, pool: Pool): void {
  pages.get('/', async (request, reply) =>
    sendPage(request, reply, { title: 'Eventos', body: showcase(await listEventsOnSale(pool)) }),
  );

  pages.get<{ Params: { id: string } }>('/eventos/:id', async (request, reply) => {
    const event = await findEventOnSale(pool, request.params.id);
    if (!event) return sendNotFound(request, reply);
    return sendPage(request, reply, {
      title: event.name,
      body: html`<p>Início: ${formatDateTime(event.startsAt)}</p>
        <p>Local: ${event.venue}</p>
        <p>Preço: ${formatReais(event.priceCents)}</p>`,
    });
  });
}
