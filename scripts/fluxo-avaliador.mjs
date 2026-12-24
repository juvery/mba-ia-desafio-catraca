// Percorre os passos 2 a 16 do Fluxo do avaliador contra o produto no ar, por HTTP, como faria
// uma pessoa com navegador e curl. Leva cerca de 1 minuto: os blocos independentes correm juntos.
// Uso: node scripts/fluxo-avaliador.mjs [endereço]   (padrão: http://127.0.0.1:4700)
const WEB = (process.argv[2] ?? 'http://127.0.0.1:4700').replace(/\/$/, '');
const KEY = process.env.PARTNER_API_KEY ?? 'catraca-parceiro-local';
const DAY = 86_400_000;
const RUN = Date.now().toString(36);

let failures = 0;
function check(step, what, ok, seen = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} passo ${step}: ${what}${ok || seen === '' ? '' : ` | visto: ${seen}`}`,
  );
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const localDate = (daysAhead) =>
  new Date(Date.now() + daysAhead * DAY - 3 * 3_600_000).toISOString().slice(0, 16);

/** Navegador mínimo: guarda cookies e segue redirecionamentos. */
class Browser {
  cookies = new Map();
  async request(path, form) {
    let url = new URL(path, WEB);
    let options = form ? { method: 'POST', body: new URLSearchParams(form) } : {};
    for (let hop = 0; hop < 6; hop++) {
      const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const response = await fetch(url, { ...options, redirect: 'manual', headers: { cookie } });
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(';');
        const cut = pair.indexOf('=');
        this.cookies.set(pair.slice(0, cut), pair.slice(cut + 1));
      }
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        const html = await response.text();
        return { status: response.status, path: url.pathname, html, text: toText(html) };
      }
      url = new URL(location, url);
      options = {};
    }
    throw new Error(`Redirecionamentos demais a partir de ${path}`);
  }
  get(path) {
    return this.request(path);
  }
  post(path, form) {
    return this.request(path, form);
  }
}
const toText = (html) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

async function api(method, path, { body, key = KEY } = {}) {
  const headers = {};
  if (key !== null) headers['X-Api-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${WEB}/api/partner${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
const listed = async (id) => (await api('GET', '/events')).body.find((event) => event.id === id);
const buyByApi = (id, cardNumber, buyerEmail = 't@example.com') =>
  api('POST', `/events/${id}/purchases`, { body: { buyerEmail, cardNumber } });
const ticketStatus = async (id) => (await api('GET', `/tickets/${id}`)).body.status;
async function waitStatus(id, wanted, limitMs) {
  const limit = Date.now() + limitMs;
  let status;
  do {
    status = await ticketStatus(id);
    if (status === wanted) return status;
    await sleep(200);
  } while (Date.now() < limit);
  return status;
}

async function login(email, password) {
  const browser = new Browser();
  const page = await browser.post('/entrar', { email, password });
  if (page.status !== 200) throw new Error(`Login de ${email} falhou: ${page.status}`);
  return browser;
}
const eventForm = (name, capacity, price, days = 30) => ({
  name,
  startsAt: localDate(days),
  venue: 'Bar do Teste',
  capacity: String(capacity),
  price,
});
async function createEvent(organizer, name, capacity, price) {
  const page = await organizer.post('/organizador/eventos', eventForm(name, capacity, price));
  const id = /^\/organizador\/eventos\/([^/]+)$/.exec(page.path)?.[1];
  if (!id) throw new Error(`Criação de ${name} falhou: ${page.status} em ${page.path}`);
  return { id, name, path: page.path };
}
async function createPublished(organizer, name, capacity, price) {
  const event = await createEvent(organizer, name, capacity, price);
  await organizer.post(`${event.path}/publicar`, {});
  return event;
}
const LABELS = [
  'Confirmados',
  'Pendentes',
  'Check-ins',
  'Vagas disponíveis',
  'Receita',
  'Estornados',
];
async function panel(organizer, event) {
  const { text } = await organizer.get(event.path);
  return LABELS.map((label) => new RegExp(`${label}:? (R\\$ [\\d.,]+|\\d+)`).exec(text)?.[1]).join(
    ' / ',
  );
}
async function checkin(organizer, event, code) {
  return (await organizer.post(`${event.path}/check-in`, { code })).text;
}

async function salesAndCheckin() {
  const a = await login('organizador.a@catraca.local', 'catraca-a');
  const visitor = new Browser();
  const e1 = await createEvent(a, `E1 ${RUN}`, 2, '100,00');
  check(2, 'rascunho fora da vitrine', !(await visitor.get('/')).text.includes(e1.name));
  check(2, 'rascunho fora da API', !(await listed(e1.id)));

  const past = await a.post('/organizador/eventos', eventForm(`Ontem ${RUN}`, 2, '100,00', -1));
  const own = await a.get('/organizador');
  check(
    3,
    'data de ontem rejeitada',
    past.status === 422 && !own.text.includes(`Ontem ${RUN}`),
    past.status,
  );

  await a.post(`${e1.path}/publicar`, {});
  const item = await listed(e1.id);
  check(4, 'publicado na vitrine', (await visitor.get('/')).text.includes(e1.name));
  check(
    4,
    'publicado na API com 2 vagas e 10000',
    item?.availableSeats === 2 && item?.priceCents === 10000,
    JSON.stringify(item),
  );

  const buyer = new Browser();
  await buyer.post('/cadastro', {
    name: 'Ana Teste',
    email: `ana.${RUN}@example.com`,
    password: 'segredo1',
  });
  const boughtAt = Date.now();
  const mine = await buyer.post(`/eventos/${e1.id}/comprar`, { cardNumber: '4000000000000001' });
  check(
    5,
    'compra na vitrine nasce pendente',
    mine.path === '/meus-ingressos' && /pendente/i.test(mine.text),
    mine.path,
  );
  let page = mine;
  while (!/confirmado/i.test(page.text) && Date.now() - boughtAt < 5000) {
    await sleep(200);
    page = await buyer.get('/meus-ingressos');
  }
  const c1 = /\b[A-Z0-9]{8}\b/.exec(page.text)?.[0];
  check(
    5,
    `confirmado em até 5 s, com evento e código (${Date.now() - boughtAt} ms)`,
    /confirmado/i.test(page.text) && page.text.includes(e1.name) && !!c1,
  );

  const slowAt = Date.now();
  const t2 = await buyByApi(e1.id, '4000000000000004', 't2@example.com');
  check(
    6,
    'compra pela API: 202 pending',
    t2.status === 202 && t2.body.status === 'pending',
    JSON.stringify(t2),
  );
  check(6, 'pendente ocupa a vaga', (await listed(e1.id))?.availableSeats === 0);
  const soldOut = await buyByApi(e1.id, '4000000000000001');
  check(
    7,
    'API responde 409 sold_out',
    soldOut.status === 409 && soldOut.body.error === 'sold_out',
    JSON.stringify(soldOut),
  );
  check(
    7,
    'vitrine exibe Ingressos esgotados',
    (await buyer.get(`/eventos/${e1.id}`)).text.includes('Ingressos esgotados'),
  );

  await sleep(slowAt + 45_000 - Date.now());
  check(8, 'T2 recusado', (await ticketStatus(t2.body.ticketId)) === 'declined');
  check(8, 'a vaga voltou', (await listed(e1.id))?.availableSeats === 1);
  const t3 = await buyByApi(e1.id, '4000000000000001');
  check(
    8,
    'T3 confirmado em até 5 s',
    (await waitStatus(t3.body.ticketId, 'confirmed', 5000)) === 'confirmed',
  );

  const small = await a.post(`${e1.path}/editar`, eventForm(e1.name, 1, '100,00'));
  check(9, 'lotação abaixo das ocupadas rejeitada', small.status === 422, small.status);
  const edited = await a.post(`${e1.path}/editar`, eventForm(e1.name, 3, '150,00'));
  check(9, 'preço e lotação novos aceitos', edited.status === 200, edited.status);
  const t4 = await buyByApi(e1.id, '4000000000000001');
  await waitStatus(t4.body.ticketId, 'confirmed', 6000);
  let numbers = await panel(a, e1);
  check(9, 'painel de E1', numbers === '3 / 0 / 0 / 0 / R$ 350,00 / 0', numbers);

  for (const [code, message] of [
    [c1, 'Entrada liberada'],
    [c1, 'Ingresso já utilizado'],
    [t2.body.code, 'Ingresso não confirmado'],
    ['ZZZZZZZZ', 'Ingresso inválido para este evento'],
  ]) {
    check(10, message, (await checkin(a, e1, code)).includes(message));
  }
  numbers = await panel(a, e1);
  check(10, 'painel com 1 check-in', numbers === '3 / 0 / 1 / 0 / R$ 350,00 / 0', numbers);

  const b = await login('organizador.b@catraca.local', 'catraca-b');
  const participant = await login('participante@catraca.local', 'catraca-p');
  check(11, 'lista de B sem E1', !(await b.get('/organizador')).text.includes(e1.name));
  for (const [who, browser] of [
    ['organizador B', b],
    ['participante', participant],
    ['visitante', visitor],
  ]) {
    const seen = await browser.get(e1.path);
    const leaked = [e1.name, 'R$ 350,00', 'Confirmados', c1].some((text) =>
      seen.html.includes(text),
    );
    check(11, `${who} não vê dados de E1 (${seen.status})`, !leaked);
  }
  const e2 = await createPublished(b, `E2 ${RUN}`, 1, '20,00');
  const t7 = await buyByApi(e2.id, '4000000000000001');
  check(
    11,
    'C3 é inválido em E1',
    (await checkin(a, e1, t7.body.code)).includes('Ingresso inválido para este evento'),
  );
}

async function cancellation() {
  const a = await login('organizador.a@catraca.local', 'catraca-a');
  const e3 = await createPublished(a, `E3 ${RUN}`, 5, '50,00');
  const slowAt = Date.now();
  const t5 = (await buyByApi(e3.id, '4000000000000003')).body;
  const t6 = (await buyByApi(e3.id, '4000000000000001')).body;
  check(12, 'T6 confirmado', (await waitStatus(t6.ticketId, 'confirmed', 6000)) === 'confirmed');
  await a.post(`${e3.path}/cancelar`, {});
  check(12, 'T5 ainda não tinha resposta no cancelamento', Date.now() - slowAt < 30_000);

  const refused = await buyByApi(e3.id, '4000000000000001');
  check(13, 'fora da vitrine', !(await new Browser().get('/')).text.includes(e3.name));
  check(13, 'fora da API', !(await listed(e3.id)));
  check(
    13,
    'compra responde 404',
    refused.status === 404 && refused.body.error === 'event_not_available',
    JSON.stringify(refused),
  );
  check(13, 'T6 estornado', (await waitStatus(t6.ticketId, 'refunded', 10_000)) === 'refunded');
  check(13, 'T5 cancelado', (await waitStatus(t5.ticketId, 'cancelled', 10_000)) === 'cancelled');
  const page = await a.get(e3.path);
  const edit = await a.post(`${e3.path}/editar`, eventForm('Mudei', 9, '1,00'));
  check(
    13,
    'gestão não permite editar',
    !page.html.includes('name="capacity"') && edit.status === 409,
    edit.status,
  );

  await sleep(slowAt + 45_000 - Date.now());
  check(14, 'T5 continua cancelado', (await ticketStatus(t5.ticketId)) === 'cancelled');
  check(
    14,
    'C6 resulta em Evento cancelado',
    (await checkin(a, e3, t6.code)).includes('Evento cancelado'),
  );
  const numbers = await panel(a, e3);
  check(14, 'painel de E3', numbers === '0 / 0 / 0 / 0 / R$ 0,00 / 1', numbers);
}

async function burst(name) {
  const a = await login('organizador.a@catraca.local', 'catraca-a');
  const event = await createPublished(a, `${name} ${RUN}`, 5, '10,00');
  const answers = await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      buyByApi(event.id, '4000000000000001', `carga${i}@example.com`),
    ),
  );
  const count = (status) => answers.filter((answer) => answer.status === status).length;
  check(
    15,
    `${name}: 5 respostas 202 e 25 respostas 409`,
    count(202) === 5 && count(409) === 25,
    `${count(202)} e ${count(409)}`,
  );
  await sleep(6000);
  const numbers = await panel(a, event);
  check(15, `painel de ${name}`, numbers === '5 / 0 / 0 / 0 / R$ 50,00 / 0', numbers);
}

async function contractErrors() {
  const body = { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' };
  for (const key of [null, 'errada']) {
    for (const [method, path, options] of [
      ['GET', '/events', {}],
      ['POST', '/events/x/purchases', { body }],
      ['GET', '/tickets/x', {}],
    ]) {
      const answer = await api(method, path, { ...options, key });
      check(
        16,
        `${method} ${path} ${key ? 'com chave errada' : 'sem chave'}: 401`,
        answer.status === 401 && answer.body.error === 'unauthorized',
        JSON.stringify(answer),
      );
    }
  }
  const a = await login('organizador.a@catraca.local', 'catraca-a');
  const event = await createPublished(a, `Erros ${RUN}`, 1, '10,00');
  const invalid = await buyByApi(event.id, '123');
  check(
    16,
    'cartão 123: 422',
    invalid.status === 422 && invalid.body.error === 'invalid_request',
    JSON.stringify(invalid),
  );
  const missing = await api('GET', '/tickets/inexistente');
  check(
    16,
    'ingresso inexistente: 404',
    missing.status === 404 && missing.body.error === 'ticket_not_found',
    JSON.stringify(missing),
  );
}

const blocks = await Promise.allSettled([
  salesAndCheckin(),
  cancellation(),
  burst('E4'),
  burst('E5'),
  contractErrors(),
]);
for (const block of blocks) {
  if (block.status === 'rejected') {
    failures++;
    console.log(`FALHOU bloco interrompido: ${block.reason?.stack ?? block.reason}`);
  }
}
console.log(
  failures ? `\n${failures} verificação(ões) falharam.` : '\nPassos 2 a 16: tudo passou.',
);
process.exit(failures ? 1 : 0);
