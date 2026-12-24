import { createHash, randomBytes } from 'node:crypto';
// Declara `request.cookies` e `reply.setCookie`.
import type {} from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from '../../db.ts';
import { html, type SafeHtml } from '../../http/html.ts';
import { renderPage } from '../../http/layout.ts';
import type { Role, SessionUser } from './accounts.ts';

export type { SessionUser };

declare module 'fastify' {
  interface FastifyInstance {
    sessionPool: Pool;
  }
  interface FastifyRequest {
    user: SessionUser | null;
    session: { tokenHash: string; flash: string | null } | null;
  }
}

const COOKIE = 'catraca_sid';
const TTL_SECONDS = 7 * 24 * 60 * 60;
// Sem `Secure`: o produto roda em HTTP local e o navegador não devolveria o cookie.
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', path: '/' } as const;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function startSession(
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await request.server.sessionPool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [hashToken(token), userId, TTL_SECONDS],
  );
  reply.setCookie(COOKIE, token, { ...COOKIE_OPTIONS, maxAge: TTL_SECONDS });
}

export async function endSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.session) {
    await request.server.sessionPool.query('DELETE FROM sessions WHERE token_hash = $1', [
      request.session.tokenHash,
    ]);
  }
  reply.clearCookie(COOKIE, COOKIE_OPTIONS);
}

async function loadSession(request: FastifyRequest): Promise<void> {
  const token = request.cookies[COOKIE];
  if (!token) return;
  const tokenHash = hashToken(token);
  const { rows } = await request.server.sessionPool.query<SessionUser & { flash: string | null }>(
    `SELECT u.id, u.name, u.email, u.role, s.flash
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );
  if (!rows[0]) return;
  const { flash, ...user } = rows[0];
  request.user = user;
  request.session = { tokenHash, flash };
}

async function writeFlash(request: FastifyRequest, message: string | null): Promise<void> {
  if (!request.session) return;
  request.session.flash = message;
  await request.server.sessionPool.query('UPDATE sessions SET flash = $2 WHERE token_hash = $1', [
    request.session.tokenHash,
    message,
  ]);
}

/** Mensagem exibida uma vez, na próxima página renderizada. Sem sessão, é ignorada. */
export async function setFlash(request: FastifyRequest, message: string): Promise<void> {
  await writeFlash(request, message);
}

function menu(user: SessionUser | null): SafeHtml {
  if (!user) return html`<a href="/entrar">Entrar</a> <a href="/cadastro">Criar conta</a>`;
  const area =
    user.role === 'organizer'
      ? html`<a href="/organizador">Meus eventos</a>`
      : html`<a href="/meus-ingressos">Meus ingressos</a>`;
  return html`${area} <form method="post" action="/sair"><button>Sair</button></form>`;
}

export type SendPageOptions = { title: string; body: SafeHtml; status?: number };

export async function sendPage(
  request: FastifyRequest,
  reply: FastifyReply,
  { title, body, status = 200 }: SendPageOptions,
): Promise<FastifyReply> {
  const notice = request.session?.flash ?? undefined;
  if (notice) await writeFlash(request, null);
  return reply
    .code(status)
    .type('text/html; charset=utf-8')
    .send(renderPage({ title, nav: menu(request.user), notice, body }));
}

export function sendForbidden(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
  return sendPage(request, reply, {
    status: 403,
    title: 'Acesso negado',
    body: html`<p>Você não tem permissão para acessar esta página.</p>`,
  });
}

export function sendNotFound(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
  return sendPage(request, reply, {
    status: 404,
    title: 'Página não encontrada',
    body: html`<p>O endereço que você abriu não existe.</p>`,
  });
}

function requireRole(role: Role) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      // O login volta por GET: o endereço de um POST não teria página para mostrar.
      const next = request.method === 'GET' ? `?next=${encodeURIComponent(request.url)}` : '';
      return reply.redirect(`/entrar${next}`);
    }
    if (request.user.role !== role) return sendForbidden(request, reply);
  };
}

export const requireOrganizer = requireRole('organizer');
export const requireParticipant = requireRole('participant');

function isForeignOrigin(origin: string, host: string | undefined): boolean {
  try {
    return new URL(origin).host !== host?.toLowerCase();
  } catch {
    return true;
  }
}

/**
 * Liga sessão e checagem de origem no escopo das páginas HTML. Precisa do `@fastify/cookie`
 * já registrado nesse escopo.
 */
export function setupSessions(pages: FastifyInstance, pool: Pool): void {
  pages.decorate('sessionPool', pool);
  pages.decorateRequest('user', null);
  pages.decorateRequest('session', null);
  pages.addHook('onRequest', loadSession);
  pages.addHook('onRequest', async (request, reply) => {
    const { origin, host } = request.headers;
    if (request.method === 'POST' && origin !== undefined && isForeignOrigin(origin, host)) {
      return sendForbidden(request, reply);
    }
  });
}
