import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import gameServer from '../../../server.js';
import { registerAccountRoutes } from './account-routes.mjs';

const { createGameApplication, headers } = gameServer;

export async function createPlatform({
  storage, closeStorage, secureCookies = false, clock = Date.now, authProvider,
  gameClock = clock,
  assets = new URL('../dist/', import.meta.url),
}) {
  if (!storage) throw new Error('Creasecraft needs a PostgreSQL snapshot store.');
  if (authProvider && !secureCookies) throw new Error('Account sign-in requires HTTPS and secure cookies.');
  await access(new URL('index.html', assets));
  const accountStore = authProvider ? await storage.openAccountStore() : null;
  const app = Fastify({ requestTimeout: 10_000, connectionTimeout: 10_000, bodyLimit: 4096 });
  app.setErrorHandler((error, request, reply) => {
    const status = Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 500
      ? error.statusCode : 500;
    if (status === 500) request.log.error({ event: 'request_failed', requestId: request.id }, 'A platform request failed');
    return reply.header('Cache-Control', 'no-store').code(status).send({
      error: status === 500 ? 'The platform could not complete this request.' : 'The request could not be accepted.',
    });
  });
  const accounts = registerAccountRoutes(app, { provider: authProvider, store: accountStore, clock });
  const game = createGameApplication({ storage, secureCookies, clock: gameClock, production: true });

  app.addHook('onClose', async () => {
    await game.close();
    await closeStorage?.();
  });
  app.route({
    method: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    url: '/api/*',
    exposeHeadRoute: false,
    async onRequest(request, reply) {
      const isLeague = /^\/api\/leagues(?:\/|\?|$)/.test(request.raw.url);
      const session = isLeague ? await accounts.authenticate(request.raw) : null;
      if (session && request.method === 'POST') {
        if (!accounts.permitsMutation(request.raw, session)) {
          return reply.code(403).header('Cache-Control', 'no-store').send({ error: 'Refresh the page before updating your club.' });
        }
        if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return reply.code(415).header('Cache-Control', 'no-store').send({ error: 'Send a JSON request.' });
        }
      }
      reply.hijack();
      await game.handle(request.raw, reply.raw, {
        accountId: session?.account.id ?? null,
        accountsRequired: accounts.configured,
      });
    },
    handler() {},
  });
  await app.register(fastifyStatic, {
    root: fileURLToPath(assets),
    index: ['index.html'],
    wildcard: true,
    dotfiles: 'deny',
    cacheControl: false,
    setHeaders(response) {
      for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
      response.setHeader('Cache-Control', 'no-cache');
    },
  });
  return app;
}
