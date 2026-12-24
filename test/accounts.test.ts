import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, validateSignup, verifyPassword } from '../src/features/accounts/accounts.ts';

const valid = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo1' };

test('validação aceita os limites e normaliza nome e e-mail', () => {
  const { values, errors } = validateSignup({
    name: `  ${'a'.repeat(120)} `,
    email: ' Ana@Exemplo.COM ',
    password: '123456',
  });
  assert.deepEqual(errors, []);
  assert.equal(values.name.length, 120);
  assert.equal(values.email, 'ana@exemplo.com');
  assert.deepEqual(validateSignup({ ...valid, password: 'x'.repeat(200) }).errors, []);
});

test('validação recusa cada campo fora da regra', () => {
  const invalid = [
    { name: '   ' },
    { name: 'a'.repeat(121) },
    { email: '' },
    { email: 'abc' },
    { email: 'a@b' },
    { email: 'a b@c.com' },
    { email: 'a\0@c.com' },
    { email: `${'a'.repeat(250)}@c.com` },
    { password: '' },
    { password: '12345' },
    { password: 'x'.repeat(201) },
  ];
  for (const change of invalid) {
    const { errors } = validateSignup({ ...valid, ...change });
    assert.equal(errors.length, 1, JSON.stringify(change));
  }
});

test('o hash usa sal por conta e só confere com a senha certa', async () => {
  const [first, second] = await Promise.all([hashPassword('segredo1'), hashPassword('segredo1')]);
  assert.notEqual(first, second);
  assert.ok(!first.includes('segredo1'));
  assert.equal(await verifyPassword('segredo1', first), true);
  assert.equal(await verifyPassword('segredo2', first), false);
});
