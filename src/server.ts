import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db.ts';
import { runMigrations } from './migrate.ts';
import { runSeed } from './seed.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

const applied = await runMigrations(pool);
console.log(`Migrações aplicadas agora: ${applied.length ? applied.join(', ') : 'nenhuma'}`);
await runSeed(pool);
console.log('Seed carregada.');

const app = await buildApp({ pool, config });
await app.listen({ host: config.host, port: config.port });
console.log(`Catraca ouvindo na porta ${config.port}.`);

async function shutdown(): Promise<void> {
  await app.close();
  await pool.end();
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
