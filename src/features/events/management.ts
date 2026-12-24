import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db, Pool } from '../../db.ts';
import { errorList } from '../../http/form.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { formatDateTime, toInputDateTime } from '../../shared/dates.ts';
import { formatReais } from '../../shared/money.ts';
import { sendNotFound, sendPage } from '../accounts/session.ts';
import { type EventInput, type EventRow, type EventStatus, findOwnedEvent } from './events.ts';

/** Bloco da página de gestão. `render` devolve `null` quando não se aplica ao evento. */
export type ManagementSection = {
  id: string;
  order: number;
  render(ctx: { event: EventRow; db: Db }): Promise<SafeHtml | null>;
};

declare module 'fastify' {
  interface FastifyInstance {
    /** Outras features acrescentam as suas com `push`. */
    managementSections: ManagementSection[];
  }
  interface FastifyRequest {
    ownedEvent: EventRow | null;
  }
}

export const STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function setupManagement(pages: FastifyInstance): void {
  pages.decorate('managementSections', [] as ManagementSection[]);
  pages.decorateRequest('ownedEvent', null);
}

/**
 * `preHandler` das rotas `/organizador/eventos/:id...`, sempre depois de `requireOrganizer`.
 * Evento de outro dono responde igual a evento inexistente.
 */
export async function loadOwnedEvent(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as { id: string };
  const event = request.user
    ? await findOwnedEvent(request.server.sessionPool, id, request.user.id)
    : null;
  if (!event) return sendNotFound(request, reply);
  request.ownedEvent = event;
}

/** O evento posto na request por `loadOwnedEvent`. */
export function ownedEvent(request: FastifyRequest): EventRow {
  if (!request.ownedEvent) throw new Error('Rota sem loadOwnedEvent no preHandler.');
  return request.ownedEvent;
}

export function eventForm(action: string, values: EventInput, button: string): SafeHtml {
  return html`<form method="post" action="${action}">
    <label>Nome <input name="name" value="${values.name}" required maxlength="200"></label>
    <label>Início <input type="datetime-local" name="startsAt" value="${values.startsAt}" required></label>
    <label>Local <input name="venue" value="${values.venue}" required maxlength="200"></label>
    <label>Lotação <input name="capacity" value="${values.capacity}" required inputmode="numeric"></label>
    <label>Preço (R$) <input name="price" value="${values.price}" required inputmode="decimal"></label>
    <button>${button}</button>
  </form>`;
}

function formValues(event: EventRow): EventInput {
  return {
    name: event.name,
    startsAt: toInputDateTime(event.startsAt),
    venue: event.venue,
    capacity: String(event.capacity),
    price: formatReais(event.priceCents).replace('R$ ', ''),
  };
}

// As seções de F02 são montadas a cada pedido porque a edição devolve o que foi digitado.
function ownSections(values: EventInput): ManagementSection[] {
  return [
    {
      id: 'publicacao',
      order: 20,
      async render({ event }) {
        if (event.status !== 'draft') return null;
        return html`<h2>Publicação</h2>
          <form method="post" action="/organizador/eventos/${event.id}/publicar">
            <button>Publicar evento</button>
          </form>`;
      },
    },
    {
      id: 'edicao',
      order: 30,
      async render({ event }) {
        if (event.status === 'cancelled') return null;
        const action = `/organizador/eventos/${event.id}/editar`;
        return html`<h2>Editar</h2>${eventForm(action, values, 'Salvar alterações')}`;
      },
    },
  ];
}

function summary(event: EventRow): SafeHtml {
  return html`<p>Estado: <strong>${STATUS_LABELS[event.status]}</strong></p>
    <p>${formatDateTime(event.startsAt)} · ${event.venue} · lotação ${event.capacity} ·
      ${formatReais(event.priceCents)}</p>
    ${
      event.status === 'published'
        ? html`<p><a href="/eventos/${event.id}">Ver página pública</a></p>`
        : null
    }`;
}

export type ManagementOptions = {
  status?: number;
  errors?: string[];
  /** Valores digitados numa edição recusada. */
  values?: EventInput;
};

export async function renderManagement(
  request: FastifyRequest,
  reply: FastifyReply,
  event: EventRow,
  { status = 200, errors = [], values = formValues(event) }: ManagementOptions = {},
): Promise<FastifyReply> {
  const db: Pool = request.server.sessionPool;
  const sections = [...ownSections(values), ...request.server.managementSections].sort(
    (a, b) => a.order - b.order,
  );
  const blocks: SafeHtml[] = [];
  for (const section of sections) {
    const content = await section.render({ event, db });
    if (content) blocks.push(html`<section id="${section.id}">${content}</section>`);
  }
  return sendPage(request, reply, {
    status,
    title: event.name,
    body: html`${errorList(errors)}${summary(event)}${blocks}`,
  });
}
