import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { html } from '../src/http/html.ts';
import { runMigrations } from '../src/migrate.ts';
import { runSeed } from '../src/seed.ts';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

test('a aplicação responde saudável com o banco no ar', async () => {
  const response = await ctx.app.inject('/health');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
});

test('migrações e seed podem rodar de novo sem efeito', async () => {
  assert.deepEqual(await runMigrations(ctx.pool), []);
  await runSeed(ctx.pool);
});

test('valor interpolado no HTML é escapado, inclusive dentro de lista', () => {
  const ataque = '<script>"\'&';
  const saida = html`<p>${ataque}</p>${[html`<b>${ataque}</b>`]}`.value;
  const seguro = '&lt;script&gt;&quot;&#39;&amp;';
  assert.equal(saida, `<p>${seguro}</p><b>${seguro}</b>`);
});

test('o modo padrão do gateway respeita as faixas do brief', () => {
  const { gateway } = loadConfig({ DATABASE_URL: 'postgres://x' });
  assert.ok(gateway.fast.minMs >= 2000 && gateway.fast.maxMs <= 5000);
  assert.ok(gateway.slow.minMs >= 30000 && gateway.slow.maxMs <= 40000);
});

test('faixa de gateway inválida impede a subida com mensagem clara', () => {
  assert.throws(
    () => loadConfig({ DATABASE_URL: 'postgres://x', GATEWAY_FAST_MS: '9-1' }),
    /GATEWAY_FAST_MS inválido: "9-1"/,
  );
});
