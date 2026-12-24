import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { toIsoLocal } from '../../shared/dates.ts';
import { isValidEmail, normalizeEmail } from '../accounts/accounts.ts';
import type { Gateway } from '../purchases/gateway.ts';
import {
  findTicket,
  listEventsWithSeats,
  type PurchaseResult,
  purchaseTicket,
} from '../purchases/purchases.ts';

type PurchaseError = Extract<PurchaseResult, { ok: false }>['error'];

export type PartnerApiDeps = { pool: Pool; gateway: Gateway; apiKey: string };

const PURCHASE_ERRORS: Record<PurchaseError, [status: number, error: string]> = {
  invalid_card: [422, 'invalid_request'],
  event_not_available: [404, 'event_not_available'],
  sold_out: [409, 'sold_out'],
};

function sendError(reply: FastifyReply, status: number, error: string): FastifyReply {
  return reply.code(status).send({ error });
}

// Sobre o hash, os dois lados têm o mesmo tamanho e o tempo não revela nada da chave.
const digest = (text: string) => createHash('sha256').update(text).digest();

function keyChecker(apiKey: string): (header: unknown) => boolean {
  const expected = digest(apiKey);
  return (header) =>
    typeof header === 'string' && header !== '' && timingSafeEqual(digest(header), expected);
}

/** `null` se o corpo não trouxer os dois campos como texto ou o e-mail for inválido. */
function readPurchase(body: unknown): { buyerEmail: string; cardNumber: string } | null {
  const { buyerEmail, cardNumber } = (body ?? {}) as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || typeof cardNumber !== 'string') return null;
  const email = normalizeEmail(buyerEmail);
  return isValidEmail(email) ? { buyerEmail: email, cardNumber } : null;
}

// Corpo ilegível (JSON quebrado, vazio, de outro tipo ou grande demais) é pedido inválido,
// não o 400, 413 ou 415 do framework.
function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const status = error.statusCode ?? 500;
  if (status >= 400 && status < 500) {
    // O corpo de uma rota desconhecida também é lido, e ela continua sendo desconhecida.
    if (request.is404) return sendError(reply, 404, 'not_found');
    return sendError(reply, 422, 'invalid_request');
  }
  console.error(`Erro em ${request.method} ${request.routeOptions.url}:`, error.stack);
  return sendError(reply, 500, 'internal_error');
}

function isRoutable(segment: string): boolean {
  try {
    decodeURIComponent(segment);
    return segment.length <= 100;
  } catch {
    return false;
  }
}

/**
 * O roteador recusa id com `%` malformado ou longo demais antes de qualquer hook, com o formato
 * e o status do framework. Trocado por um que não existe, o pedido segue o caminho normal:
 * chave, corpo e 404.
 */
export function rewritePartnerUrl({ url = '/' }: { url?: string | undefined }): string {
  if (!url.startsWith('/api/partner/')) return url;
  const [path = '', ...query] = url.split('?');
  const segments = path.split('/').map((segment) => (isRoutable(segment) ? segment : '-'));
  return [segments.join('/'), ...query].join('?');
}

/** API de parceiros. Escopo próprio: sem sessão, sem cookie e com erros sempre em JSON. */
export function partnerApi({ pool, gateway, apiKey }: PartnerApiDeps) {
  return async (api: FastifyInstance): Promise<void> => {
    const isValidKey = keyChecker(apiKey);
    // Em `onRequest`, antes de ler o corpo: sem chave, nada mais é examinado.
    api.addHook('onRequest', async (request, reply) => {
      if (!isValidKey(request.headers['x-api-key'])) return sendError(reply, 401, 'unauthorized');
    });
    api.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'not_found'));
    api.setErrorHandler(handleError);

    api.get('/events', async () => {
      const events = await listEventsWithSeats(pool);
      return events.map(({ id, name, startsAt, priceCents, availableSeats }) => ({
        id,
        name,
        startsAt: toIsoLocal(startsAt),
        priceCents,
        availableSeats,
      }));
    });

    api.post<{ Params: { eventId: string } }>(
      '/events/:eventId/purchases',
      async (request, reply) => {
        const purchase = readPurchase(request.body);
        if (!purchase) return sendError(reply, 422, 'invalid_request');
        const result = await purchaseTicket(pool, gateway, {
          ...purchase,
          eventId: request.params.eventId,
          participantId: null,
          channel: 'partner',
        });
        if (!result.ok) return sendError(reply, ...PURCHASE_ERRORS[result.error]);
        const { id: ticketId, code, status } = result.ticket;
        return reply.code(202).send({ ticketId, code, status });
      },
    );

    api.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (request, reply) => {
      const ticket = await findTicket(pool, request.params.ticketId);
      if (!ticket) return sendError(reply, 404, 'ticket_not_found');
      const { id: ticketId, code, eventId, status, checkedInAt } = ticket;
      return { ticketId, code, eventId, status, checkedIn: checkedInAt !== null };
    });
  };
}
