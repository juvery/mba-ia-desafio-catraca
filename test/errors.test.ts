import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { createTestApp, type TestApp } from './support/app.ts';
import { createClient } from './support/client.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

test('erro inesperado vira página 500 em português, com o detalhe só no log', async () => {
  const log = mock.method(console, 'error', () => undefined);
  await ctx.pool.query('ALTER TABLE events RENAME TO events_fora');
  try {
    const response = await createClient(ctx.app).get('/');
    assert.equal(response.statusCode, 500);
    assert.match(String(response.headers['content-type']), /text\/html/);
    assert.match(response.body, /Erro interno/);
    assert.doesNotMatch(response.body, /events|relation/);
    assert.match(String(log.mock.calls[0]?.arguments[1]), /relation "events" does not exist/);
  } finally {
    await ctx.pool.query('ALTER TABLE events_fora RENAME TO events');
    log.mock.restore();
  }
});

test('erro 4xx do framework mantém o status e sai como página', async () => {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/entrar',
    headers: { 'content-type': 'text/xml' },
    payload: '<a/>',
  });
  assert.equal(response.statusCode, 415);
  assert.match(String(response.headers['content-type']), /text\/html/);
  assert.match(response.body, /Pedido não aceito/);
});
