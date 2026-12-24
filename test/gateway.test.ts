import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGateway } from '../src/features/purchases/gateway.ts';

const delays = { fast: { minMs: 2000, maxMs: 4000 }, slow: { minMs: 31_000, maxMs: 38_000 } };

test('cada final de cartão tem o resultado e a faixa de tempo do brief', () => {
  const gateway = createGateway(delays);
  const cases = [
    ['4000000000000001', 'approved', delays.fast],
    ['4000000000000002', 'declined', delays.fast],
    ['4000000000000003', 'approved', delays.slow],
    ['4000000000000004', 'declined', delays.slow],
    ['4000000000009999', 'declined', delays.fast],
  ] as const;
  for (const [card, outcome, range] of cases) {
    for (let draw = 0; draw < 50; draw++) {
      const before = Date.now();
      const response = gateway.submit(card);
      const delay = response.respondAt.getTime() - before;
      assert.equal(response.outcome, outcome, card);
      assert.ok(delay >= range.minMs && delay <= range.maxMs + 50, `${card}: ${delay} ms`);
    }
  }
});
