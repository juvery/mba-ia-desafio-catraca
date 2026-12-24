import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { errorList, field } from '../../http/form.ts';
import { html } from '../../http/html.ts';
import {
  authenticate,
  createParticipant,
  EMAIL_TAKEN,
  INVALID_CREDENTIALS,
  type Signup,
  validateSignup,
} from './accounts.ts';
import { endSession, sendPage, startSession } from './session.ts';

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
      ${errorList(errors)}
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
      ${errorList(failed ? [INVALID_CREDENTIALS] : [])}
      <form method="post" action="/entrar">
        <input type="hidden" name="next" value="${next}">
        <label>E-mail <input type="email" name="email" value="${email}" required></label>
        <label>Senha <input type="password" name="password" required></label>
        <button>Entrar</button>
      </form>`,
  });
}

export function registerAccountRoutes(pages: FastifyInstance, pool: Pool): void {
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
