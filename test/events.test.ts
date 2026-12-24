import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { findOwnedEvent, lockEvent } from '../src/features/events/events.ts';
import { html } from '../src/http/html.ts';
import { toInputDateTime } from '../src/shared/dates.ts';
import { createTestApp, type TestApp } from './support/app.ts';
import { type Client, createClient } from './support/client.ts';

let ctx: TestApp;
let a: Client;
let b: Client;
before(async () => {
  ctx = await createTestApp();
  a = await loginAs('organizador.a@catraca.local', 'catraca-a');
  b = await loginAs('organizador.b@catraca.local', 'catraca-b');
});
after(() => ctx.close());

async function loginAs(email: string, password: string): Promise<Client> {
  const user = createClient(ctx.app);
  await user.login(email, password);
  return user;
}

const inDays = (days: number) => toInputDateTime(new Date(Date.now() + days * 86_400_000));

const valid = () => ({
  name: 'Sarau',
  startsAt: inDays(30),
  venue: 'Galpão 3',
  capacity: '2',
  price: '100,00',
});

async function createEvent(form: Record<string, string> = valid()): Promise<string> {
  const response = await a.post('/organizador/eventos', form);
  assert.equal(response.statusCode, 302, response.body);
  return String(response.headers.location).split('/').at(-1) as string;
}

async function publishedEvent(form: Record<string, string> = valid()): Promise<string> {
  const id = await createEvent(form);
  await a.post(`/organizador/eventos/${id}/publicar`);
  return id;
}

const row = async (id: string) =>
  (await ctx.pool.query('SELECT * FROM events WHERE id = $1', [id])).rows[0];
const total = async () =>
  (await ctx.pool.query('SELECT count(*)::int AS total FROM events')).rows[0].total as number;
const visit = (url: string) => createClient(ctx.app).get(url);

test('F02-C1: cria rascunho com centavos e o horário de São Paulo', async () => {
  const id = await createEvent({ ...valid(), startsAt: '2099-03-10T21:30' });
  const event = await row(id);
  assert.equal(event.price_cents, 10_000);
  assert.equal(event.capacity, 2);
  assert.equal(event.status, 'draft');
  assert.equal(event.starts_at.toISOString(), '2099-03-11T00:30:00.000Z');
  assert.match((await a.get(`/organizador/eventos/${id}`)).body, /Evento criado como rascunho/);
});

test('F02-C1: cada dado inválido responde 422 e nada é criado', async () => {
  const invalid = [
    { name: '  ' },
    { name: 'x'.repeat(201) },
    { venue: '' },
    { venue: 'x'.repeat(201) },
    { startsAt: inDays(-1) },
    { startsAt: '2099-02-30T10:00' },
    { startsAt: '' },
    { capacity: '0' },
    { capacity: '-1' },
    { capacity: '1.5' },
    { capacity: 'abc' },
    { capacity: '1000001' },
    { capacity: '9'.repeat(30) },
    { price: '0' },
    { price: '-5' },
    { price: 'abc' },
  ];
  const count = await total();
  for (const change of invalid) {
    const response = await a.post('/organizador/eventos', { ...valid(), ...change });
    assert.equal(response.statusCode, 422, JSON.stringify(change));
    assert.match(response.body, /class="erro"/);
  }
  assert.equal(await total(), count);
});

test('F02-C1: o formulário recusado devolve o que foi digitado, escapado', async () => {
  const response = await a.post('/organizador/eventos', {
    ...valid(),
    name: '"><script>',
    price: 'abc',
  });
  assert.match(response.body, /value="&quot;&gt;&lt;script&gt;"/);
  assert.match(response.body, /value="abc"/);
});

test('F02-C2: rascunho fica fora da vitrine e sem página pública', async () => {
  const id = await createEvent({ ...valid(), name: 'Rascunho secreto' });
  assert.doesNotMatch((await visit('/')).body, /Rascunho secreto/);
  assert.equal((await visit(`/eventos/${id}`)).statusCode, 404);
});

test('F02-C3: publicado aparece na vitrine, por data de início', async () => {
  const later = await publishedEvent({ ...valid(), name: 'Depois', startsAt: '2031-01-02T20:00' });
  await publishedEvent({ ...valid(), name: 'Antes', startsAt: '2030-01-02T20:00' });
  const home = (await visit('/')).body;
  for (const text of ['Depois', '02/01/2030 20:00', 'Galpão 3', 'R$ 100,00']) {
    assert.ok(home.includes(text), text);
  }
  assert.ok(home.indexOf('>Antes<') < home.indexOf('>Depois<'));
  const page = await visit(`/eventos/${later}`);
  assert.equal(page.statusCode, 200);
  assert.ok(page.body.includes('R$ 100,00'));
});

test('F02-C4: edição inválida não grava', async () => {
  const id = await publishedEvent();
  const before = await row(id);
  for (const change of [{ startsAt: inDays(-1) }, { price: '0' }]) {
    const response = await a.post(`/organizador/eventos/${id}/editar`, { ...valid(), ...change });
    assert.equal(response.statusCode, 422, JSON.stringify(change));
    assert.match(response.body, /class="erro"/);
  }
  assert.deepEqual(await row(id), before);
});

test('F02-C4: edição válida grava e aparece na gestão e na vitrine', async () => {
  const id = await publishedEvent();
  const form = {
    name: 'Nome novo',
    startsAt: '2099-07-01T19:00',
    venue: 'Praça',
    capacity: '3',
    price: '150,00',
  };
  const response = await a.post(`/organizador/eventos/${id}/editar`, form);
  assert.equal(response.headers.location, `/organizador/eventos/${id}`);
  const management = (await a.get(`/organizador/eventos/${id}`)).body;
  const home = (await visit('/')).body;
  for (const text of ['Nome novo', 'Praça', 'R$ 150,00', '01/07/2099 19:00']) {
    assert.ok(management.includes(text), text);
    assert.ok(home.includes(text), text);
  }
  assert.equal((await row(id)).capacity, 3);
});

test('F02-C4: reenviar o formulário preenchido não muda o evento', async () => {
  const id = await createEvent({ ...valid(), price: '1.234,56' });
  const before = await row(id);
  const { body } = await a.get(`/organizador/eventos/${id}`);
  const form = Object.fromEntries(
    Object.keys(valid()).map((name) => [
      name,
      new RegExp(`name="${name}" value="([^"]*)"`).exec(body)?.[1] ?? '',
    ]),
  );
  assert.equal(form.price, '1.234,56');
  assert.equal((await a.post(`/organizador/eventos/${id}/editar`, form)).statusCode, 302);
  assert.deepEqual(await row(id), before);
});

test('F02-C5: cada evento tem a própria gestão, e publicar duas vezes é 409', async () => {
  const first = await createEvent({ ...valid(), name: 'Primeiro' });
  const second = await createEvent({ ...valid(), name: 'Segundo' });
  assert.notEqual(first, second);
  const page = await a.get(`/organizador/eventos/${second}`);
  assert.match(page.body, /<h1>Segundo<\/h1>/);
  assert.ok(page.body.includes(`action="/organizador/eventos/${second}/editar"`));
  assert.ok(page.body.includes(`action="/organizador/eventos/${second}/publicar"`));
  await a.post(`/organizador/eventos/${second}/publicar`);
  const again = await a.post(`/organizador/eventos/${second}/publicar`);
  assert.equal(again.statusCode, 409);
  assert.match(again.body, /já está publicado/);
  assert.doesNotMatch(again.body, /\/publicar"/);
});

test('evento cancelado sai do ar e não aceita edição nem publicação', async () => {
  const id = await publishedEvent({ ...valid(), name: 'Cancelado de teste' });
  await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
  const before = await row(id);
  assert.doesNotMatch((await visit('/')).body, /Cancelado de teste/);
  assert.equal((await visit(`/eventos/${id}`)).statusCode, 404);
  for (const action of ['editar', 'publicar']) {
    const response = await a.post(`/organizador/eventos/${id}/${action}`, valid());
    assert.equal(response.statusCode, 409, action);
    assert.match(response.body, /foi cancelado/);
    assert.doesNotMatch(response.body, /<form method="post" action="\/organizador/);
  }
  assert.deepEqual(await row(id), before);
});

test('F02-C6: a lista só traz os eventos do próprio organizador', async () => {
  await createEvent({ ...valid(), name: 'Só de A' });
  assert.match((await a.get('/organizador')).body, /Só de A/);
  const list = await b.get('/organizador');
  assert.equal(list.statusCode, 200);
  assert.doesNotMatch(list.body, /Só de A/);
});

test('F02-C6: endereço direto de evento alheio responde como inexistente', async () => {
  const id = await createEvent({ ...valid(), name: 'Alheio' });
  const before = await row(id);
  const missing = await b.get('/organizador/eventos/evt_nao_existe');
  assert.equal(missing.statusCode, 404);
  const attempts = [
    await b.get(`/organizador/eventos/${id}`),
    await b.post(`/organizador/eventos/${id}/editar`, valid()),
    await b.post(`/organizador/eventos/${id}/editar`, { name: '' }),
    await b.post(`/organizador/eventos/${id}/publicar`),
  ];
  for (const response of attempts) {
    assert.equal(response.statusCode, 404);
    assert.equal(response.body, missing.body);
  }
  const participant = await loginAs('participante@catraca.local', 'catraca-p');
  const forbidden = await participant.get(`/organizador/eventos/${id}`);
  assert.equal(forbidden.statusCode, 403);
  assert.doesNotMatch(forbidden.body, /Alheio/);
  const visitor = await visit(`/organizador/eventos/${id}`);
  assert.equal(visitor.statusCode, 302);
  assert.match(String(visitor.headers.location), /^\/entrar/);
  assert.deepEqual(await row(id), before);
});

test('XF-01: o evento fica ligado à conta que o criou', async () => {
  const id = await createEvent({ ...valid(), name: 'Ligado a A' });
  assert.equal((await row(id)).organizer_id, 'usr_seed_organizador_a');
  const again = await loginAs('organizador.a@catraca.local', 'catraca-a');
  assert.match((await again.get('/organizador')).body, /Ligado a A/);
  assert.doesNotMatch((await b.get('/organizador')).body, /Ligado a A/);
});

test('caractere nulo no endereço é 404, não erro interno', async () => {
  assert.equal((await visit('/eventos/%00')).statusCode, 404);
  assert.equal((await a.get('/organizador/eventos/%00')).statusCode, 404);
});

test('lockEvent segura a linha até o fim da transação', async () => {
  const id = await createEvent();
  const owner = 'usr_seed_organizador_a';
  const tx = await ctx.pool.connect();
  const other = await ctx.pool.connect();
  try {
    await tx.query('BEGIN');
    assert.equal((await lockEvent(tx, id))?.id, id);
    await assert.rejects(
      other.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE NOWAIT', [id]),
      /could not obtain lock/,
    );
    await tx.query('ROLLBACK');
  } finally {
    tx.release();
    other.release();
  }
  assert.equal((await findOwnedEvent(ctx.pool, id, owner))?.priceCents, 10_000);
});

test('a gestão intercala as seções registradas pela ordem', async () => {
  const id = await createEvent();
  const registered = ctx.app.managementSections.length;
  const section = (name: string, order: number) => ({
    id: name,
    order,
    render: async ({ event }: { event: { id: string } }) => html`<p>${name} de ${event.id}</p>`,
  });
  // Como F05 a F07 vão fazer. A lista é desta aplicação, então não vaza para outro arquivo.
  ctx.app.managementSections.push(section('cancelamento', 90), section('painel', 10));
  ctx.app.managementSections.push({ id: 'ausente', order: 50, render: async () => null });
  try {
    const { body } = await a.get(`/organizador/eventos/${id}`);
    const found = [...body.matchAll(/<section id="([^"]+)">/g)].map((match) => match[1]);
    // O primeiro 'painel' é o de F07; o segundo é o falso, registrado depois.
    const expected = ['painel', 'painel', 'publicacao', 'edicao', 'check-in', 'cancelamento'];
    assert.deepEqual(found, expected);
    assert.ok(body.includes(`painel de ${id}`));
  } finally {
    ctx.app.managementSections.length = registered;
  }
});

/** Espera a requisição parar na trava de quem segura o evento. */
async function waitForBlockedQuery(): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const { rowCount } = await ctx.pool.query(
      `SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rowCount) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test('editar e publicar decidem pelo estado lido depois da trava', async () => {
  for (const action of ['publicar', 'editar', 'publicar', 'editar']) {
    const id = action === 'editar' ? await publishedEvent() : await createEvent();
    const before = await row(id);
    const holder = await ctx.pool.connect();
    try {
      await holder.query('BEGIN');
      await lockEvent(holder, id);
      const pending = a.post(`/organizador/eventos/${id}/${action}`, {
        ...valid(),
        name: 'Não deve gravar',
      });
      await waitForBlockedQuery();
      // Um cancelamento que ganhou a trava: quem esperava tem de ler o estado novo.
      await holder.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
      await holder.query('COMMIT');
      const response = await pending;
      assert.equal(response.statusCode, 409, action);
      assert.match(response.body, /foi cancelado/);
    } finally {
      holder.release();
    }
    assert.deepEqual(await row(id), { ...before, status: 'cancelled' });
  }
});
