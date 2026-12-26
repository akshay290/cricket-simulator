import { createPlatform } from './application.mjs';
import { connectPostgres } from './postgres.mjs';
import { createOidcProvider, readOidcEnvironment } from './oidc.mjs';

const host = process.env.CREASECRAFT_HOST ?? '127.0.0.1';
const port = Number(process.env.CREASECRAFT_PORT ?? 8788);
const secureCookies = process.env.CREASECRAFT_SECURE_COOKIES === '1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Choose a valid CREASECRAFT_PORT.');
if (!secureCookies && host !== '127.0.0.1' && host !== '::1') {
  throw new Error('Remote access requires HTTPS termination and CREASECRAFT_SECURE_COOKIES=1.');
}

let database;
let app;
try {
  const oidc = readOidcEnvironment(process.env);
  if (oidc && !secureCookies) throw new Error('Account sign-in requires CREASECRAFT_SECURE_COOKIES=1.');
  const authProvider = await createOidcProvider(oidc);
  database = await connectPostgres(process.env.DATABASE_URL);
  app = await createPlatform({ storage: database.storage, closeStorage: database.close, secureCookies, authProvider });
  const address = await app.listen({ host, port });
  console.log(`Creasecraft platform listening at ${address}`);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { void app.close(); });
  }
} catch (error) {
  if (app) await app.close();
  else if (database) await database.close();
  console.error(`Could not start the platform (${error.code ?? error.name}).`);
  if (!process.env.DATABASE_URL) console.error('Set DATABASE_URL for the Creasecraft PostgreSQL database.');
  process.exitCode = 1;
}
