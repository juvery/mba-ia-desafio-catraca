import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { html } from '../../http/html.ts';
import {
  authenticate,
  createParticipant,
  EMAIL_TAKEN,
  INVALID_CREDENTIALS,
  type Signup,
  validateSignup,
} from './accounts.ts';
import { endSession, requireOrganizer, sendPage, startSession } from './session.ts';

/** Campo de formulário como texto. Ausente ou repetido vira vazio, para a validação recusar. */
function field(source: unknown, name: string): string {
  const value = (source as Record<string, unknown> | undefined)?.[name];
  // O Postgres não aceita o caractere nulo em texto.
  return typeof value === 'string' ? value.replaceAll('\0', '') : '';
}

/** Só caminho local, em ASCII visível: barra dupla ou invertida levaria a outro site. */
function localPath(next: string): string | null {
  return /^\/(?![/\\])[\x21-\x7e]*$/.test(next) ? next : null;
}

function signupPage(
  request: FastifyRequest,
  reply: FastifyReply,
  { name, email }: Pick<Signup, 'name' | 'email'>,
  errors: string[] = [],
) {
  return sendPage(request, reply, {
    status: errors.length ? 422 : 200,
    title: 'Criar conta',
    body: html`
      ${errors.map((error) => html`<p class="erro" role="alert">${error}</p>`)}
      <form method="post" action="/cadastro">
        <label>Nome <input name="name" value="${name}" required maxlength="120"></label>
        <label>E-mail <input type="email" name="email" value="${email}" required maxlength="254"></label>
        <label>Senha <input type="password" name="password" required minlength="6" maxlength="200"></label>
        <button>Criar conta</button>
      </form>`,
  });
}

function loginPage(
  request: FastifyRequest,
  reply: FastifyReply,
  { email, next, failed = false }: { email: string; next: string; failed?: boolean },
) {
  return sendPage(request, reply, {
    status: failed ? 401 : 200,
    title: 'Entrar',
    body: html`
      ${failed ? html`<p class="erro" role="alert">${INVALID_CREDENTIALS}</p>` : null}
      <form method="post" action="/entrar">
        <input type="hidden" name="next" value="${next}">
        <label>E-mail <input type="email" name="email" value="${email}" required></label>
        <label>Senha <input type="password" name="password" required></label>
        <button>Entrar</button>
      </form>`,
  });
}

export function registerAccountRoutes(pages: FastifyInstance, pool: Pool): void {
  // Provisórias: a vitrine (`/`) e a área do organizador passam a ser da F02.
  pages.get('/', (request, reply) =>
    sendPage(request, reply, { title: 'Eventos', body: html`<p>Nenhum evento à venda.</p>` }),
  );
  pages.get('/organizador', { preHandler: requireOrganizer }, (request, reply) =>
    sendPage(request, reply, { title: 'Meus eventos', body: html`` }),
  );

  pages.get('/cadastro', (request, reply) => signupPage(request, reply, { name: '', email: '' }));

  pages.post('/cadastro', async (request, reply) => {
    const { values, errors } = validateSignup({
      name: field(request.body, 'name'),
      email: field(request.body, 'email'),
      password: field(request.body, 'password'),
    });
    if (errors.length) return signupPage(request, reply, values, errors);
    const user = await createParticipant(pool, values);
    if (!user) return signupPage(request, reply, values, [EMAIL_TAKEN]);
    await startSession(request, reply, user.id);
    return reply.redirect('/');
  });

  pages.get('/entrar', (request, reply) =>
    loginPage(request, reply, { email: '', next: field(request.query, 'next') }),
  );

  pages.post('/entrar', async (request, reply) => {
    const email = field(request.body, 'email');
    const next = field(request.body, 'next');
    const user = await authenticate(pool, email, field(request.body, 'password'));
    if (!user) return loginPage(request, reply, { email, next, failed: true });
    await startSession(request, reply, user.id);
    const home = user.role === 'organizer' ? '/organizador' : '/';
    return reply.redirect(localPath(next) ?? home);
  });

  pages.post('/sair', async (request, reply) => {
    await endSession(request, reply);
    return reply.redirect('/');
  });
}
