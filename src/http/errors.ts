import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { html } from './html.ts';
import { renderPage } from './layout.ts';

/**
 * Erro nas páginas HTML. Não consulta o banco, que pode ser o que falhou, e não mostra o
 * detalhe, que fica só no log.
 */
export function handlePageError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const status = error.statusCode ?? 500;
  const clientFault = status >= 400 && status < 500;
  if (!clientFault) {
    console.error(`Erro em ${request.method} ${request.routeOptions.url}:`, error.stack);
  }
  const page = renderPage({
    title: clientFault ? 'Pedido não aceito' : 'Erro interno',
    body: clientFault
      ? html`<p>Não foi possível processar o que foi enviado.</p>`
      : html`<p>Algo deu errado do nosso lado. Tente de novo em instantes.</p>`,
  });
  return reply
    .code(clientFault ? status : 500)
    .type('text/html; charset=utf-8')
    .send(page);
}
