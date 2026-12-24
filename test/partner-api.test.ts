import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApp, type TestApp } from './support/app.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

const ROUTES = [
  ['GET', '/api/partner/events'],
  ['POST', '/api/partner/events/evt_x/purchases'],
  ['GET', '/api/partner/tickets/tkt_x'],
] as const;

test('F04-C1: sem chave, com chave errada ou vazia, as rotas respondem 401', async () => {
  const headers = [{}, { 'x-api-key': 'errada' }, { 'x-api-key': '' }];
  for (const [method, url] of [...ROUTES, ['GET', '/api/partner/nada'] as const]) {
    for (const sent of headers) {
      const response = await ctx.app.inject({ method, url, headers: sent });
      assert.equal(response.statusCode, 401, url);
      assert.equal(response.body, '{"error":"unauthorized"}');
    }
  }
});
