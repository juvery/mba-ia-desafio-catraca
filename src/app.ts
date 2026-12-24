import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import type { Pool } from './db.ts';

export type AppDeps = { pool: Pool; config: Config };

/** Raiz de composição: monta a aplicação e registra cada feature. */
export async function buildApp({ pool }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(formbody);

  app.get('/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ok' };
  });

  return app;
}
