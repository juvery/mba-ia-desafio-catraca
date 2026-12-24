import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  hashPassword,
  INVALID_CREDENTIALS,
  validateSignup,
  verifyPassword,
} from '../src/features/accounts/accounts.ts';
import { runSeed } from '../src/seed.ts';
import { createTestApp, type TestApp } from './support/app.ts';
import { createClient } from './support/client.ts';

let ctx: TestApp;
before(async () => {
  ctx = await createTestApp();
});
after(() => ctx.close());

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

const ORGANIZER = 'organizador.a@catraca.local';
const PARTICIPANT = 'participante@catraca.local';

const client = () => createClient(ctx.app);
const count = async (table: 'users' | 'sessions') => {
  const { rows } = await ctx.pool.query(`SELECT count(*)::int AS total FROM ${table}`);
  return rows[0].total as number;
};
const roleOf = async (email: string) => {
  const { rows } = await ctx.pool.query('SELECT role FROM users WHERE email = $1', [email]);
  return rows.map((row) => row.role);
};

test('F01-C1: o cadastro entra logado, sempre como participante', async () => {
  const user = client();
  const response = await user.post('/cadastro', {
    ...valid,
    email: 'Nova@Exemplo.com',
    role: 'organizer',
  });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, '/');
  const home = await user.get('/');
  assert.equal(home.statusCode, 200);
  assert.match(home.body, /action="\/sair"/);
  assert.match(home.body, /Meus ingressos/);
  assert.deepEqual(await roleOf('nova@exemplo.com'), ['participant']);
  assert.equal((await user.get('/organizador')).statusCode, 403);
});

test('F01-C2: dado inválido ou e-mail repetido não cria conta', async () => {
  await client().post('/cadastro', { ...valid, email: 'repetida@exemplo.com' });
  const before = await count('users');
  const attempts = [
    { ...valid, email: 'livre@exemplo.com', name: '' },
    { ...valid, email: 'abc' },
    { ...valid, email: 'livre@exemplo.com', password: '' },
    { ...valid, email: 'REPETIDA@Exemplo.com' },
    { ...valid, email: PARTICIPANT },
  ];
  for (const form of attempts) {
    const response = await client().post('/cadastro', form);
    assert.equal(response.statusCode, 422, JSON.stringify(form));
    assert.match(response.body, /class="erro"/);
    assert.equal(response.cookies.length, 0);
  }
  assert.equal(await count('users'), before);
});

test('F01-C2: o formulário volta com os valores, sem a senha', async () => {
  const response = await client().post('/cadastro', {
    name: '"><script>',
    email: 'abc',
    password: 'nao-reexibir',
  });
  assert.match(response.body, /value="&quot;&gt;&lt;script&gt;"/);
  assert.match(response.body, /value="abc"/);
  assert.doesNotMatch(response.body, /nao-reexibir/);
});

test('F01-C2: corpo ausente ou campo repetido responde 422', async () => {
  const empty = await ctx.app.inject({ method: 'POST', url: '/cadastro' });
  assert.equal(empty.statusCode, 422);
  const repeated = await ctx.app.inject({
    method: 'POST',
    url: '/entrar',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: 'email=a%40b.com&email=c%40d.com&password=x',
  });
  assert.equal(repeated.statusCode, 401);
});

test('F01-C3: participante e organizador entram, cada um no seu destino', async () => {
  const participant = await client().login(PARTICIPANT, 'catraca-p');
  assert.equal(participant.headers.location, '/');
  const organizer = client();
  const response = await organizer.login(ORGANIZER.toUpperCase(), 'catraca-a');
  assert.equal(response.headers.location, '/organizador');
  const area = await organizer.get('/organizador');
  assert.equal(area.statusCode, 200);
  assert.match(area.body, /href="\/organizador">Meus eventos/);
});

test('F01-C3: senha errada e e-mail inexistente têm a mesma resposta, sem sessão', async () => {
  const sessions = await count('sessions');
  for (const email of [PARTICIPANT, 'ninguem@exemplo.com']) {
    const response = await client().login(email, 'errada-123');
    assert.equal(response.statusCode, 401);
    assert.ok(response.body.includes(INVALID_CREDENTIALS));
    assert.equal(response.cookies.length, 0);
  }
  assert.equal(await count('sessions'), sessions);
});

test('F01-C3: depois de sair, o cookie antigo não vale mais', async () => {
  const user = client();
  await user.login(ORGANIZER, 'catraca-a');
  const copied = Object.fromEntries(user.cookies);
  const logout = await user.post('/sair');
  assert.equal(logout.headers.location, '/');
  assert.equal(user.cookies.size, 0);
  const replay = await ctx.app.inject({ url: '/organizador', cookies: copied });
  assert.equal(replay.statusCode, 302);
  assert.equal(replay.headers.location, '/entrar?next=%2Forganizador');
});

test('F01-C3: sessão vencida é tratada como visitante', async () => {
  const user = client();
  await user.login(ORGANIZER, 'catraca-a');
  await ctx.pool.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
  assert.equal((await user.get('/organizador')).statusCode, 302);
});

test('F01-C4: a seed cria as contas, repara alteração e não duplica', async () => {
  await ctx.pool.query(
    "UPDATE users SET password_hash = 'x', role = 'participant' WHERE email = $1",
    [ORGANIZER],
  );
  await runSeed(ctx.pool);
  await runSeed(ctx.pool);
  const { rows } = await ctx.pool.query(
    "SELECT email, role FROM users WHERE email LIKE '%@catraca.local' ORDER BY email",
  );
  assert.deepEqual(rows, [
    { email: ORGANIZER, role: 'organizer' },
    { email: 'organizador.b@catraca.local', role: 'organizer' },
    { email: PARTICIPANT, role: 'participant' },
  ]);
  assert.equal((await client().login(ORGANIZER, 'catraca-a')).statusCode, 302);
  assert.equal((await client().login('organizador.b@catraca.local', 'catraca-b')).statusCode, 302);
});

test('F01-C5: visitante vai para o login e volta ao destino depois de entrar', async () => {
  const user = client();
  const blocked = await user.get('/organizador?aba=1');
  assert.equal(blocked.statusCode, 302);
  const next = '/organizador?aba=1';
  assert.equal(blocked.headers.location, `/entrar?next=${encodeURIComponent(next)}`);
  const form = await user.get(String(blocked.headers.location));
  assert.ok(form.body.includes(`name="next" value="${next}"`));
  const login = await user.post('/entrar', { email: ORGANIZER, password: 'catraca-a', next });
  assert.equal(login.headers.location, next);
});

test('F01-C5: next que sai do site é ignorado', async () => {
  const external = [
    '//exemplo.com',
    '/\\exemplo.com',
    'https://exemplo.com',
    '/\t/exemplo.com',
    '/\r\nx: y',
    '/ação',
  ];
  for (const next of external) {
    const response = await client().post('/entrar', {
      email: ORGANIZER,
      password: 'catraca-a',
      next,
    });
    assert.equal(response.headers.location, '/organizador', JSON.stringify(next));
  }
});

test('F01-C5: participante recebe 403 com o layout e o menu dele', async () => {
  const user = client();
  await user.login(PARTICIPANT, 'catraca-p');
  const response = await user.get('/organizador');
  assert.equal(response.statusCode, 403);
  assert.match(response.body, /Acesso negado/);
  assert.match(response.body, /Meus ingressos/);
});

test('página inexistente responde 404 com o menu de quem está vendo', async () => {
  const visitor = await client().get('/nao-existe');
  assert.equal(visitor.statusCode, 404);
  assert.match(visitor.body, /Página não encontrada/);
  assert.match(visitor.body, /Criar conta/);
  const user = client();
  await user.login(ORGANIZER, 'catraca-a');
  assert.match((await user.get('/nao-existe')).body, /Meus eventos/);
});

test('POST de outra origem é recusado sem efeito', async () => {
  const host = 'catraca.local:4700';
  const form = { email: ORGANIZER, password: 'catraca-a' };
  const sessions = await count('sessions');
  for (const origin of ['http://outro.local:4700', 'http://catraca.local:4701', 'null']) {
    const response = await client().post('/entrar', form, { host, origin });
    assert.equal(response.statusCode, 403, origin);
  }
  assert.equal(await count('sessions'), sessions);
  const same = await client().post('/entrar', form, { host, origin: `http://${host}` });
  assert.equal(same.statusCode, 302);
});

test('a mensagem de uso único aparece uma vez, escapada', async () => {
  const user = client();
  await user.login(PARTICIPANT, 'catraca-p');
  await ctx.pool.query("UPDATE sessions SET flash = 'Feito <b>'");
  assert.match((await user.get('/')).body, /role="status">Feito &lt;b&gt;</);
  assert.doesNotMatch((await user.get('/')).body, /Feito/);
});

test('F01-C6: a senha não fica em claro e contas com a mesma senha têm hashes diferentes', async () => {
  await client().post('/cadastro', { ...valid, email: 'um@exemplo.com' });
  await client().post('/cadastro', { ...valid, email: 'dois@exemplo.com' });
  const { rows } = await ctx.pool.query(
    "SELECT password_hash FROM users WHERE email IN ('um@exemplo.com', 'dois@exemplo.com')",
  );
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].password_hash, rows[1].password_hash);
  for (const row of rows) assert.ok(!row.password_hash.includes(valid.password));
});

test('F01-C6: o cookie é protegido e o banco guarda só o hash do token', async () => {
  await ctx.pool.query('DELETE FROM sessions');
  const response = await client().login(PARTICIPANT, 'catraca-p');
  const header = String(response.headers['set-cookie']);
  assert.match(header, /^catraca_sid=/);
  assert.match(header, /; HttpOnly/);
  assert.match(header, /; SameSite=Lax/);
  assert.match(header, /; Max-Age=604800/);
  const token = response.cookies[0]?.value ?? '';
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  const { rows } = await ctx.pool.query('SELECT token_hash FROM sessions');
  assert.deepEqual(rows, [{ token_hash: createHash('sha256').update(token).digest('hex') }]);
});
