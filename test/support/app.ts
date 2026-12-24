import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../../src/app.ts';
import { type Config, loadConfig } from '../../src/config.ts';
import { createPool, type Pool } from '../../src/db.ts';
import { runMigrations } from '../../src/migrate.ts';
import { runSeed } from '../../src/seed.ts';

export type TestApp = {
  app: FastifyInstance;
  pool: Pool;
  config: Config;
  close: () => Promise<void>;
};

/**
 * Sobe a aplicação de verdade contra um banco novo, só deste arquivo de teste. Assim os
 * arquivos rodam em paralelo sem dividir dados. O gateway responde em milissegundos.
 */
export async function createTestApp(env: NodeJS.ProcessEnv = {}): Promise<TestApp> {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) throw new Error('DATABASE_URL não definida. Rode os testes por scripts/gates.sh.');

  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const config = loadConfig({
    GATEWAY_FAST_MS: '30-60',
    GATEWAY_SLOW_MS: '600-700',
    PAYMENT_POLL_MS: '20',
    ...env,
    DATABASE_URL: url.href,
  });
  const pool = createPool(config.databaseUrl);
  await runMigrations(pool);
  await runSeed(pool);
  const app = await buildApp({ pool, config });
  await app.ready();

  return {
    app,
    pool,
    config,
    close: async () => {
      await app.close();
      await pool.end();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
