import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from '../../db.ts';
import { toIsoLocal } from '../../shared/dates.ts';
import { listEventsWithSeats } from '../purchases/purchases.ts';

export type PartnerApiDeps = { pool: Pool; apiKey: string };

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

/** API de parceiros. Escopo próprio: sem sessão, sem cookie e com erros sempre em JSON. */
export function partnerApi({ pool, apiKey }: PartnerApiDeps) {
  return async (api: FastifyInstance): Promise<void> => {
    const isValidKey = keyChecker(apiKey);
    // Em `onRequest`, antes de ler o corpo: sem chave, nada mais é examinado.
    api.addHook('onRequest', async (request, reply) => {
      if (!isValidKey(request.headers['x-api-key'])) return sendError(reply, 401, 'unauthorized');
    });
    api.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'not_found'));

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
  };
}
