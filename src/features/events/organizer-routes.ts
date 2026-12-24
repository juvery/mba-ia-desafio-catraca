import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { errorList, field } from '../../http/form.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { formatDateTime } from '../../shared/dates.ts';
import { requireOrganizer, sendPage, setFlash } from '../accounts/session.ts';
import {
  type ChangeResult,
  createEvent,
  type EventInput,
  type EventRow,
  listOwnedEvents,
  publishEvent,
  updateEvent,
} from './events.ts';
import {
  eventForm,
  loadOwnedEvent,
  ownedEvent,
  renderManagement,
  STATUS_LABELS,
} from './management.ts';

const EMPTY: EventInput = { name: '', startsAt: '', venue: '', capacity: '', price: '' };

function readInput(body: unknown): EventInput {
  return {
    name: field(body, 'name'),
    startsAt: field(body, 'startsAt'),
    venue: field(body, 'venue'),
    capacity: field(body, 'capacity'),
    price: field(body, 'price'),
  };
}

function eventList(events: EventRow[]): SafeHtml {
  if (!events.length) return html`<p>Você ainda não tem eventos.</p>`;
  return html`<table>
    <thead><tr><th>Evento</th><th>Início</th><th>Estado</th></tr></thead>
    <tbody>${events.map(
      (event) => html`<tr>
        <td><a href="/organizador/eventos/${event.id}">${event.name}</a></td>
        <td>${formatDateTime(event.startsAt)}</td>
        <td>${STATUS_LABELS[event.status]}</td>
      </tr>`,
    )}</tbody>
  </table>`;
}

function newEventPage(
  request: FastifyRequest,
  reply: FastifyReply,
  values: EventInput,
  errors: string[] = [],
) {
  return sendPage(request, reply, {
    status: errors.length ? 422 : 200,
    title: 'Novo evento',
    body: html`${errorList(errors)}${eventForm('/organizador/eventos', values, 'Criar evento')}`,
  });
}

/** Depois de editar ou publicar: redireciona no sucesso, mostra o motivo na recusa. */
async function finishChange(
  request: FastifyRequest,
  reply: FastifyReply,
  result: ChangeResult,
  { done, values }: { done: string; values?: EventInput },
) {
  if (!result.ok) {
    const { event, status, errors } = result;
    // Numa recusa pelo estado, o que foi digitado não tem mais onde entrar.
    const typed = status === 422 && values ? { values } : {};
    return renderManagement(request, reply, event, { status, errors, ...typed });
  }
  await setFlash(request, done);
  return reply.redirect(`/organizador/eventos/${ownedEvent(request).id}`);
}

export function registerOrganizerRoutes(pages: FastifyInstance, pool: Pool): void {
  const organizer = { preHandler: requireOrganizer };
  const owner = { preHandler: [requireOrganizer, loadOwnedEvent] };

  pages.get('/organizador', organizer, async (request, reply) => {
    const events = await listOwnedEvents(pool, request.user?.id ?? '');
    return sendPage(request, reply, {
      title: 'Meus eventos',
      body: html`<p><a href="/organizador/eventos/novo">Novo evento</a></p>${eventList(events)}`,
    });
  });

  pages.get('/organizador/eventos/novo', organizer, (request, reply) =>
    newEventPage(request, reply, EMPTY),
  );

  pages.post('/organizador/eventos', organizer, async (request, reply) => {
    const values = readInput(request.body);
    const result = await createEvent(pool, request.user?.id ?? '', values);
    if (!result.ok) return newEventPage(request, reply, values, result.errors);
    await setFlash(request, 'Evento criado como rascunho.');
    return reply.redirect(`/organizador/eventos/${result.id}`);
  });

  pages.get('/organizador/eventos/:id', owner, (request, reply) =>
    renderManagement(request, reply, ownedEvent(request)),
  );

  pages.post('/organizador/eventos/:id/editar', owner, async (request, reply) => {
    const values = readInput(request.body);
    const result = await updateEvent(pool, ownedEvent(request).id, values);
    return finishChange(request, reply, result, { done: 'Alterações salvas.', values });
  });

  pages.post('/organizador/eventos/:id/publicar', owner, async (request, reply) => {
    const result = await publishEvent(pool, ownedEvent(request).id);
    return finishChange(request, reply, result, { done: 'Evento publicado.' });
  });
}
