import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import type { Pool } from './db.ts';
import { registerAccountRoutes } from './features/accounts/routes.ts';
import { sendNotFound, setupSessions } from './features/accounts/session.ts';
import { registerCancellationRoutes } from './features/cancellation/routes.ts';
import { registerCheckInRoutes } from './features/checkin/routes.ts';
import { registerDashboardSection } from './features/dashboard/routes.ts';
import { setupManagement } from './features/events/management.ts';
import { registerOrganizerRoutes } from './features/events/organizer-routes.ts';
import { registerPublicEventRoutes } from './features/events/public-routes.ts';
import { partnerApi, rewritePartnerUrl } from './features/partner-api/routes.ts';
import { createGateway } from './features/purchases/gateway.ts';
import { type PaymentWorker, startPaymentWorker } from './features/purchases/payment-worker.ts';
import { registerPurchaseRoutes } from './features/purchases/routes.ts';
import { handlePageError } from './http/errors.ts';

export type AppDeps = { pool: Pool; config: Config };

/** Raiz de composição: monta a aplicação e registra cada feature. */
export async function buildApp({ pool, config }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, rewriteUrl: rewritePartnerUrl });

  app.get('/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ok' };
  });

  // Na raiz para as seções ficarem alcançáveis por quem monta a aplicação.
  setupManagement(app);

  // Um gateway por aplicação. Quem vende fora das páginas (a API de parceiros) recebe este
  // mesmo objeto, registrado aqui na raiz.
  const gateway = createGateway(config.gateway);
  let worker: PaymentWorker | undefined;
  app.addHook('onReady', async () => {
    worker = startPaymentWorker(pool, config.paymentPollMs);
  });
  app.addHook('onClose', async () => worker?.stop());

  await app.register(partnerApi({ pool, gateway, apiKey: config.partnerApiKey }), {
    prefix: '/api/partner',
  });

  // Páginas HTML: tudo que usa cookie, sessão e formulário fica neste escopo.
  await app.register(async (pages) => {
    await pages.register(cookie);
    await pages.register(formbody);
    setupSessions(pages, pool);
    pages.setNotFoundHandler(sendNotFound);
    pages.setErrorHandler(handlePageError);
    registerAccountRoutes(pages, pool);
    registerPublicEventRoutes(pages, pool, gateway);
    registerPurchaseRoutes(pages, pool);
    registerOrganizerRoutes(pages, pool);
    registerCancellationRoutes(pages, pool);
    registerCheckInRoutes(pages, pool);
    registerDashboardSection(pages);
  });

  return app;
}
