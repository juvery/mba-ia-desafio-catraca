import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { type CheckInResult, checkIn } from '../src/features/checkin/checkin.ts';
import type { Gateway } from '../src/features/purchases/gateway.ts';
import {
  findTicket,
  purchaseTicket,
  type TicketRow,
  type TicketStatus,
} from '../src/features/purchases/purchases.ts';
import { createTestApp, type TestApp } from './support/app.ts';
import { type Client, createClient } from './support/client.ts';

let ctx: TestApp;
let owner: Client;
before(async () => {
  // A resposta lenta não vence durante o arquivo: o pendente não depende do relógio.
  ctx = await createTestApp({ GATEWAY_SLOW_MS: '60000-60000' });
  owner = await loggedIn('organizador.a@catraca.local', 'catraca-a');
});
after(() => ctx.close());

// Responde só daqui a uma hora: o status é o que o teste gravar.
const never: Gateway = {
  submit: () => ({ outcome: 'approved', respondAt: new Date(Date.now() + 3_600_000) }),
};

let events = 0;
async function newEvent(): Promise<string> {
  const id = `evt_checkin_${++events}`;
  await ctx.pool.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, 'usr_seed_organizador_a', 'Porta', 'Galpão', now() + interval '30 days', 100,
             10000, 'published')`,
    [id],
  );
  return id;
}

async function newTicket(eventId: string, status: TicketStatus = 'confirmed'): Promise<TicketRow> {
  const result = await purchaseTicket(ctx.pool, never, {
    eventId,
    cardNumber: '4000000000000001',
    buyerEmail: 'alguem@exemplo.com',
    participantId: null,
    channel: 'partner',
  });
  assert.ok(result.ok);
  await ctx.pool.query('UPDATE tickets SET status = $2 WHERE id = $1', [result.ticket.id, status]);
  return result.ticket;
}

const cancelEvent = (id: string) =>
  ctx.pool.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [
    id,
  ]);

const attempt = (eventId: string, code: string): Promise<CheckInResult> =>
  checkIn(ctx.pool, { event: { id: eventId }, code });

const checkedInAt = async (ticket: TicketRow) =>
  (await findTicket(ctx.pool, ticket.id))?.checkedInAt?.getTime() ?? null;

test('F05-C1: código inexistente, vazio ou de outro evento é inválido', async () => {
  const id = await newEvent();
  const other = await newTicket(await newEvent());
  for (const code of ['ZZZZZZZZ', '', '   ', '\0', other.code]) {
    assert.equal(await attempt(id, code), 'invalid', JSON.stringify(code));
  }
  assert.equal(await checkedInAt(other), null);
});

test('F05-C3: só ingresso confirmado entra', async () => {
  const id = await newEvent();
  for (const status of ['pending', 'declined', 'cancelled', 'refunded'] as const) {
    const ticket = await newTicket(id, status);
    assert.equal(await attempt(id, ticket.code), 'not_confirmed', status);
    assert.equal(await checkedInAt(ticket), null, status);
  }
});

test('F05-C4: a entrada é liberada uma vez, com o código digitado de qualquer jeito', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  assert.equal(await attempt(id, `  ${ticket.code.toLowerCase()} `), 'admitted');
  const first = await checkedInAt(ticket);
  assert.notEqual(first, null);
  assert.equal(await attempt(id, ticket.code), 'already_used');
  assert.equal(await checkedInAt(ticket), first);
});

test('F05-C2: evento cancelado vence não confirmado e já utilizado, mas não o inválido', async () => {
  const id = await newEvent();
  const used = await newTicket(id);
  assert.equal(await attempt(id, used.code), 'admitted');
  const first = await checkedInAt(used);
  const confirmed = await newTicket(id);
  const declined = await newTicket(id, 'declined');
  await cancelEvent(id);

  for (const ticket of [confirmed, used, declined]) {
    assert.equal(await attempt(id, ticket.code), 'event_cancelled');
  }
  assert.equal(await checkedInAt(confirmed), null);
  assert.equal(await checkedInAt(declined), null);
  assert.equal(await checkedInAt(used), first);
  assert.equal(await attempt(id, 'ZZZZZZZZ'), 'invalid');
});

test('não confirmado vence já utilizado', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  assert.equal(await attempt(id, ticket.code), 'admitted');
  await ctx.pool.query("UPDATE tickets SET status = 'refunded' WHERE id = $1", [ticket.id]);
  assert.equal(await attempt(id, ticket.code), 'not_confirmed');
});

test('F05-C5: check-ins simultâneos do mesmo código liberam uma entrada, em 10 rodadas', async () => {
  const id = await newEvent();
  const admitted: number[] = [];
  for (let round = 0; round < 10; round++) {
    const { code } = await newTicket(id);
    const results = await Promise.all(Array.from({ length: 10 }, () => attempt(id, code)));
    admitted.push(results.filter((result) => result === 'admitted').length);
    assert.equal(results.filter((result) => result === 'already_used').length, 9);
  }
  assert.deepEqual(admitted, Array(10).fill(1));
});

/** Sonda até a condição valer, com limite. */
async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    if (await condition()) return;
    await sleep(10);
  }
  assert.fail('a condição não se cumpriu em 5 s');
}

/** Alguém neste banco está parado numa trava. */
async function someoneBlocked(): Promise<boolean> {
  const { rowCount } = await ctx.pool.query(
    `SELECT 1 FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  );
  return rowCount !== 0;
}

test('check-in durante um cancelamento espera e lê o estado novo do evento', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  const cancelling = await ctx.pool.connect();
  let waiting: Promise<CheckInResult>;
  try {
    await cancelling.query('BEGIN');
    await cancelling.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [id]);
    waiting = attempt(id, ticket.code);
    await until(someoneBlocked);
    await cancelling.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
    await cancelling.query('COMMIT');
  } finally {
    cancelling.release(true);
  }
  assert.equal(await waiting, 'event_cancelled');
  assert.equal(await checkedInAt(ticket), null);
});

// Daqui em diante, pelas páginas.

async function loggedIn(email: string, password: string): Promise<Client> {
  const client = createClient(ctx.app);
  await client.login(email, password);
  return client;
}

const managementPath = (eventId: string) => `/organizador/eventos/${eventId}`;

const postCheckIn = (client: Client, eventId: string, code: string) =>
  client.post(`${managementPath(eventId)}/check-in`, { code });

const noticeOf = (body: string) => /<p class="aviso" role="status">([^<]*)<\/p>/.exec(body)?.[1];

/** Envia o código e devolve o aviso da página para onde o check-in redireciona. */
async function submitCode(eventId: string, code: string, client = owner) {
  const response = await postCheckIn(client, eventId, code);
  assert.equal(response.statusCode, 302);
  const location = String(response.headers.location);
  assert.equal(location.split('?')[0], managementPath(eventId));
  return noticeOf((await client.get(location)).body);
}

test('F05-C1 e XF-07: a gestão tem o campo e recusa código de fora do evento', async () => {
  const id = await newEvent();
  const sibling = await newTicket(await newEvent());
  for (const eventId of [id, sibling.eventId]) {
    const { body } = await owner.get(managementPath(eventId));
    assert.match(body, /<section id="check-in">[\s\S]*name="code"/);
    assert.ok(body.includes(`action="${managementPath(eventId)}/check-in"`));
  }
  for (const code of ['ZZZZZZZZ', '', sibling.code]) {
    assert.equal(await submitCode(id, code), 'Ingresso inválido para este evento', code);
  }
  assert.equal(await checkedInAt(sibling), null);
});

test('F05-C2: no evento cancelado a seção perde o campo e o POST segue a ordem', async () => {
  const id = await newEvent();
  const used = await newTicket(id);
  assert.equal(await submitCode(id, used.code), 'Entrada liberada');
  const first = await checkedInAt(used);
  const confirmed = await newTicket(id);
  const declined = await newTicket(id, 'declined');
  await cancelEvent(id);

  const { body } = await owner.get(managementPath(id));
  assert.match(
    body,
    /<section id="check-in"><h2>Check-in<\/h2><p>Evento cancelado<\/p><\/section>/,
  );
  for (const ticket of [confirmed, used, declined]) {
    assert.equal(await submitCode(id, ticket.code), 'Evento cancelado');
  }
  assert.equal(await submitCode(id, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal(await checkedInAt(confirmed), null);
  assert.equal(await checkedInAt(declined), null);
  assert.equal(await checkedInAt(used), first);
});

test('F05-C3 e C4: os avisos, e recarregar não repete o check-in', async () => {
  const id = await newEvent();
  for (const status of ['pending', 'declined'] as const) {
    const ticket = await newTicket(id, status);
    assert.equal(await submitCode(id, ticket.code), 'Ingresso não confirmado', status);
  }
  const ticket = await newTicket(id);
  assert.equal(await submitCode(id, ` ${ticket.code.toLowerCase()}  `), 'Entrada liberada');
  const first = await checkedInAt(ticket);
  assert.equal(noticeOf((await owner.get(managementPath(id))).body), undefined);
  assert.equal(await submitCode(id, ticket.code), 'Ingresso já utilizado');
  assert.equal(await checkedInAt(ticket), first);
});

test('F05-C5: 10 POSTs simultâneos do mesmo código, em 5 ingressos', async () => {
  const id = await newEvent();
  const doors = await Promise.all(
    Array.from({ length: 10 }, () => loggedIn('organizador.a@catraca.local', 'catraca-a')),
  );
  for (let round = 0; round < 5; round++) {
    const { code } = await newTicket(id);
    const notices = await Promise.all(doors.map((door) => submitCode(id, code, door)));
    assert.deepEqual(
      notices.sort(),
      ['Entrada liberada', ...Array(9).fill('Ingresso já utilizado')],
      `rodada ${round}`,
    );
  }
});

test('F05-C6: outro organizador, participante e visitante não fazem check-in', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  const other = await loggedIn('organizador.b@catraca.local', 'catraca-b');
  const participant = await loggedIn('participante@catraca.local', 'catraca-p');
  assert.equal((await postCheckIn(other, id, ticket.code)).statusCode, 404);
  assert.equal((await postCheckIn(participant, id, ticket.code)).statusCode, 403);
  const visitor = await postCheckIn(createClient(ctx.app), id, ticket.code);
  assert.equal(visitor.statusCode, 302);
  assert.equal(visitor.headers.location, '/entrar');
  assert.equal(await checkedInAt(ticket), null);
});

test('XF-08: pendente não entra, aprovado entra e recusado nunca entra', async () => {
  const id = await newEvent();
  const participant = await loggedIn('participante@catraca.local', 'catraca-p');
  const bought = async (cardNumber: string) => {
    await participant.post(`/eventos/${id}/comprar`, { cardNumber });
    const { rows } = await ctx.pool.query(
      'SELECT id, code FROM tickets WHERE event_id = $1 ORDER BY created_at DESC LIMIT 1',
      [id],
    );
    return rows[0] as { id: string; code: string };
  };
  const approved = await bought('4000000000000003');
  const declined = await bought('4000000000000004');
  for (const { code } of [approved, declined]) {
    assert.equal(await submitCode(id, code), 'Ingresso não confirmado');
  }

  // Antecipa a resposta do gateway e espera o worker aplicá-la.
  await ctx.pool.query('UPDATE payments SET respond_at = now() WHERE ticket_id = ANY($1)', [
    [approved.id, declined.id],
  ]);
  await until(async () => {
    const tickets = await Promise.all([approved, declined].map((t) => findTicket(ctx.pool, t.id)));
    return tickets.every((ticket) => ticket?.status !== 'pending');
  });
  assert.equal(await submitCode(id, approved.code), 'Entrada liberada');
  assert.equal(await submitCode(id, declined.code), 'Ingresso não confirmado');
});

test('XW-01: ingresso vendido pela API entra no check-in e a consulta passa a dizer', async () => {
  const id = await newEvent();
  const headers = { 'x-api-key': ctx.config.partnerApiKey };
  const purchase = await ctx.app.inject({
    method: 'POST',
    url: `/api/partner/events/${id}/purchases`,
    headers,
    payload: { buyerEmail: 'parceiro@exemplo.com', cardNumber: '4000000000000001' },
  });
  assert.equal(purchase.statusCode, 202);
  const { ticketId, code } = purchase.json<{ ticketId: string; code: string }>();
  const lookup = async () =>
    (await ctx.app.inject({ url: `/api/partner/tickets/${ticketId}`, headers })).json();

  await until(async () => (await lookup()).status === 'confirmed');
  const before = await lookup();
  assert.equal(before.checkedIn, false);
  assert.equal(await submitCode(id, code), 'Entrada liberada');
  assert.deepEqual(await lookup(), { ...before, checkedIn: true });
});

// F05-C7: várias abas de uma sessão só. "Página do envio" é o endereço do `Location`.

const oneSession = () => loggedIn('organizador.a@catraca.local', 'catraca-a');

async function send(client: Client, eventId: string, code: string): Promise<string> {
  const response = await postCheckIn(client, eventId, code);
  assert.equal(response.statusCode, 302);
  return String(response.headers.location);
}

const open = async (client: Client, url: string) => (await client.get(url)).body;

const conferred = (code: string) => `Código conferido: ${code}`;

/** Um evento com um ingresso recusado, um confirmado e os dois envios, nesta ordem. */
async function twoTabs() {
  const id = await newEvent();
  const refused = await newTicket(id, 'declined');
  const confirmed = await newTicket(id);
  const client = await oneSession();
  const first = await send(client, id, refused.code);
  const second = await send(client, id, confirmed.code);
  return {
    client,
    refused: { url: first, code: refused.code, message: 'Ingresso não confirmado' },
    confirmed: { url: second, code: confirmed.code, message: 'Entrada liberada' },
  };
}

type Tab = { url: string; code: string; message: string };

async function assertOwnResult(client: Client, tab: Tab, other: Tab) {
  const body = await open(client, tab.url);
  assert.equal(noticeOf(body), tab.message);
  assert.ok(body.includes(conferred(tab.code)), 'falta o próprio código');
  assert.ok(!body.includes(other.code), 'apareceu o código do outro envio');
}

test('F05-C7: duas abas abertas na ordem do envio, cada uma com o próprio resultado', async () => {
  const { client, refused, confirmed } = await twoTabs();
  await assertOwnResult(client, refused, confirmed);
  await assertOwnResult(client, confirmed, refused);
});

test('F05-C7: duas abas abertas na ordem inversa, cada uma com o próprio resultado', async () => {
  const { client, refused, confirmed } = await twoTabs();
  await assertOwnResult(client, confirmed, refused);
  await assertOwnResult(client, refused, confirmed);
});

test('F05-C7: salvar outro evento não toma o lugar do resultado', async () => {
  const id = await newEvent();
  const other = await newEvent();
  const ticket = await newTicket(id);
  const client = await oneSession();
  const url = await send(client, id, ticket.code);
  const edit = await client.post(`${managementPath(other)}/editar`, {
    name: 'Outra porta',
    startsAt: '2099-07-01T19:00',
    venue: 'Praça',
    capacity: '10',
    price: '10,00',
  });
  assert.equal(edit.statusCode, 302);
  const body = await open(client, url);
  assert.equal(noticeOf(body), 'Entrada liberada');
  assert.ok(body.includes(conferred(ticket.code)));
});

test('F05-C7: o endereço só mostra o resultado à sessão que enviou, no mesmo evento', async () => {
  const id = await newEvent();
  const other = await newEvent();
  const ticket = await newTicket(id);
  const client = await oneSession();
  const url = await send(client, id, ticket.code);

  const elsewhere = await open(await oneSession(), url);
  const stranger = await loggedIn('organizador.b@catraca.local', 'catraca-b');
  const foreign = await stranger.get(url);
  assert.equal(foreign.statusCode, 404);
  const wrongEvent = await open(client, url.replace(id, other));
  for (const body of [elsewhere, foreign.body, wrongEvent]) {
    assert.equal(noticeOf(body), undefined);
    assert.ok(!body.includes(ticket.code));
  }

  const body = await open(client, url);
  assert.equal(noticeOf(body), 'Entrada liberada');
  assert.ok(body.includes(conferred(ticket.code)));
});

test('F05-C7: 100 pares de envios simultâneos, sem resultado trocado nem vazio', async () => {
  const id = await newEvent();
  const refused = await newTicket(id, 'declined');
  const client = await oneSession();
  const expected = [
    [refused.code, 'Ingresso não confirmado'],
    ['ZZZZZZZZ', 'Ingresso inválido para este evento'],
  ] as const;
  const wrong: string[] = [];
  for (let round = 0; round < 100; round++) {
    const urls = await Promise.all(expected.map(([code]) => send(client, id, code)));
    const pages = await Promise.all(urls.map((url) => open(client, url)));
    for (const [tab, [code, message]] of expected.entries()) {
      const body = pages[tab] ?? '';
      if (noticeOf(body) !== message || !body.includes(conferred(code))) {
        wrong.push(`rodada ${round}, ${code}: ${noticeOf(body)}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('F05-C7: recarregar não repete a mensagem nem o código', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  const client = await oneSession();
  const url = await send(client, id, ticket.code);
  const seen = await open(client, url);
  assert.equal(noticeOf(seen), 'Entrada liberada');
  assert.ok(seen.includes(conferred(ticket.code)));
  const enteredAt = await checkedInAt(ticket);

  const reloaded = await open(client, url);
  assert.equal(noticeOf(reloaded), undefined);
  assert.ok(!reloaded.includes(ticket.code));
  assert.equal(await checkedInAt(ticket), enteredAt);
});

test('F05-C7: o código conferido sai escapado e cortado em 40 caracteres', async () => {
  const id = await newEvent();
  const client = await oneSession();
  const markup = await open(client, await send(client, id, '<b>oi</b>'));
  assert.ok(markup.includes(conferred('&lt;B&gt;OI&lt;/B&gt;')));
  assert.doesNotMatch(markup, /<b>oi/i);

  const kept = 'ABCDEFGHIJ'.repeat(4);
  const long = await open(client, await send(client, id, `${kept}K`));
  assert.ok(long.includes(`${conferred(kept)}</p>`));
  assert.ok(!long.includes(`${kept}K`));

  // O corte é por caractere: um emoji na 40ª posição sai inteiro.
  const emoji = `${'A'.repeat(39)}🎫`;
  const split = await open(client, await send(client, id, `${emoji}K`));
  assert.ok(split.includes(`${conferred(emoji)}</p>`));

  const empty = await open(client, await send(client, id, '   '));
  assert.ok(empty.includes(`${conferred('(vazio)')}</p>`));
});

test('F05-C7: o endereço do resultado não leva a mensagem nem o código', async () => {
  const id = await newEvent();
  const ticket = await newTicket(id);
  const client = await oneSession();
  const url = decodeURIComponent(await send(client, id, ticket.code));
  assert.ok(!url.includes(ticket.code), url);
  assert.ok(!url.includes('Entrada'), url);
});

test('sair da conta apaga os avisos da sessão, e só os dela', async () => {
  const id = await newEvent();
  const [leaving, staying] = [await oneSession(), await oneSession()];
  const noticeId = async (client: Client) =>
    new URL(await send(client, id, 'ZZZZZZZZ'), 'http://catraca').searchParams.get('aviso');
  const ids = [await noticeId(leaving), await noticeId(staying)];

  assert.equal((await leaving.post('/sair')).statusCode, 302);

  const { rows } = await ctx.pool.query('SELECT id FROM notices WHERE id = ANY($1)', [ids]);
  assert.deepEqual(rows, [{ id: ids[1] }]);
});
