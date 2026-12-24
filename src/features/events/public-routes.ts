import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { errorList, field } from '../../http/form.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { formatDateTime } from '../../shared/dates.ts';
import { formatReais } from '../../shared/money.ts';
import {
  requireParticipant,
  type SessionUser,
  sendNotFound,
  sendPage,
  setFlash,
} from '../accounts/session.ts';
import type { Gateway } from '../purchases/gateway.ts';
import {
  availableSeats,
  countOccupiedSeats,
  listEventsWithSeats,
  purchaseTicket,
} from '../purchases/purchases.ts';
import { type EventRow, findEventOnSale } from './events.ts';

const SOLD_OUT = 'Ingressos esgotados';
const INVALID_CARD = 'Informe um número de cartão com 16 dígitos.';

function showcase(events: (EventRow & { availableSeats: number })[]): SafeHtml {
  if (!events.length) return html`<p>Nenhum evento à venda.</p>`;
  return html`<table>
    <thead><tr><th>Evento</th><th>Início</th><th>Local</th><th>Preço</th><th>Vagas</th></tr></thead>
    <tbody>${events.map(
      (event) => html`<tr>
        <td><a href="/eventos/${event.id}">${event.name}</a></td>
        <td>${formatDateTime(event.startsAt)}</td>
        <td>${event.venue}</td>
        <td>${formatReais(event.priceCents)}</td>
        <td>${event.availableSeats || SOLD_OUT}</td>
      </tr>`,
    )}</tbody>
  </table>`;
}

/** O que aparece no lugar da compra depende de quem olha. O cartão nunca volta preenchido. */
function purchaseBlock(event: EventRow, seats: number, user: SessionUser | null): SafeHtml {
  if (!seats) return html`<p><strong>${SOLD_OUT}</strong></p>`;
  const path = `/eventos/${event.id}`;
  let buy: SafeHtml;
  if (!user) {
    buy = html`<p><a href="/entrar?next=${encodeURIComponent(path)}">Entre para comprar</a></p>`;
  } else if (user.role === 'organizer') {
    buy = html`<p>Contas de organizador não compram ingressos.</p>`;
  } else {
    buy = html`<form method="post" action="${path}/comprar">
      <label>Número do cartão <input name="cardNumber" required inputmode="numeric" autocomplete="off"></label>
      <button>Comprar ingresso</button>
    </form>`;
  }
  return html`<p>Vagas disponíveis: ${seats}</p>${buy}`;
}

async function eventPage(
  request: FastifyRequest,
  reply: FastifyReply,
  pool: Pool,
  id: string,
  { status = 200, errors = [] }: { status?: number; errors?: string[] } = {},
) {
  const event = await findEventOnSale(pool, id);
  if (!event) return sendNotFound(request, reply);
  const seats = availableSeats(event, await countOccupiedSeats(pool, event.id));
  return sendPage(request, reply, {
    status,
    title: event.name,
    body: html`${errorList(errors)}
      <p>Início: ${formatDateTime(event.startsAt)}</p>
      <p>Local: ${event.venue}</p>
      <p>Preço: ${formatReais(event.priceCents)}</p>
      ${purchaseBlock(event, seats, request.user)}`,
  });
}

export function registerPublicEventRoutes(
  pages: FastifyInstance,
  pool: Pool,
  gateway: Gateway,
): void {
  pages.get('/', async (request, reply) =>
    sendPage(request, reply, {
      title: 'Eventos',
      body: showcase(await listEventsWithSeats(pool)),
    }),
  );

  pages.get<{ Params: { id: string } }>('/eventos/:id', (request, reply) =>
    eventPage(request, reply, pool, request.params.id),
  );

  pages.post<{ Params: { id: string } }>(
    '/eventos/:id/comprar',
    { preHandler: requireParticipant },
    async (request, reply) => {
      const { id } = request.params;
      const result = await purchaseTicket(pool, gateway, {
        eventId: id,
        buyerEmail: request.user?.email ?? '',
        participantId: request.user?.id ?? null,
        channel: 'storefront',
        cardNumber: field(request.body, 'cardNumber').trim(),
      });
      if (result.ok) {
        await setFlash(request, 'Compra registrada. O pagamento está em análise.');
        return reply.redirect('/meus-ingressos');
      }
      if (result.error === 'event_not_available') return sendNotFound(request, reply);
      const refusal =
        result.error === 'sold_out'
          ? { status: 409, errors: [SOLD_OUT] }
          : { status: 422, errors: [INVALID_CARD] };
      return eventPage(request, reply, pool, id, refusal);
    },
  );
}
