import { spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { createPlatform } from '../server/application.mjs';
import { createPostgresStorage } from '../server/postgres.mjs';
import { advanceDemoClock, createDemoGameClock, resumeDemoClock } from './demo-clock.mjs';
import { createFoundingDemoAudit } from './founding-demo-audit.mjs';
import { createLocalFoundingIdentity, localFoundingAuthorizationPath } from './local-founding-identity.mjs';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8790' },
  open: { type: 'boolean' },
  'advance-to': { type: 'string' },
  'resume-clock': { type: 'boolean' },
} });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 8787) {
  throw new Error('Choose a demo port between 1024 and 65535, separate from the running game on 8787.');
}
const host = '127.0.0.1';
const origin = `https://${host}:${port}`;
const directory = join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'Creasecraft', 'founding-demo', String(port));
const certPath = join(directory, 'localhost.pem');
const keyPath = join(directory, 'localhost-key.pem');

function findProgram(paths, fallback) {
  return paths.find(path => path && existsSync(path)) ?? fallback;
}

async function runOpenSsl() {
  const openssl = findProgram([
    process.env.CREASECRAFT_DEMO_OPENSSL,
    join(process.env.ProgramFiles || 'C:/Program Files', 'Git', 'usr', 'bin', 'openssl.exe'),
  ], 'openssl');
  const args = [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '30',
    '-subj', '/CN=Creasecraft Local Demo', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout', keyPath, '-out', certPath,
  ];
  await new Promise((resolve, reject) => {
    const child = spawn(openssl, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
    child.on('error', () => reject(new Error('OpenSSL is required for the local demo certificate.')));
    child.on('exit', code => code === 0 ? resolve() : reject(new Error('The local demo certificate could not be created.')));
  });
}

function pinFor(certificate) {
  const publicKey = new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(publicKey).digest('base64');
}

async function openBrowser() {
  const cert = await readFile(certPath);
  const installed = process.env.ProgramFiles || 'C:/Program Files';
  const browser = findProgram([
    process.env.CREASECRAFT_DEMO_BROWSER,
    join(installed, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ], process.platform === 'win32' ? 'chrome.exe' : 'google-chrome');
  const args = [
    `--user-data-dir=${join(directory, 'browser-profile')}`,
    `--ignore-certificate-errors-spki-list=${pinFor(cert)}`,
    '--no-first-run', '--no-default-browser-check', `${origin}/#league`,
  ];
  await new Promise((resolve, reject) => {
    const child = spawn(browser, args, { detached: true, stdio: 'ignore' });
    child.once('error', () => reject(new Error('Install Chrome or Edge, or set CREASECRAFT_DEMO_BROWSER to its executable.')));
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

function sendMessage(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function forward(req, res, upstreamPort) {
  const upstream = request({ host, port: upstreamPort, method: req.method, path: req.url, headers: req.headers }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => {
    if (res.headersSent) res.destroy();
    else sendMessage(res, 502, 'The local demo connection was interrupted.');
  });
  res.on('close', () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
}

async function startDemo() {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const audit = createFoundingDemoAudit(directory);
  let refreshCertificate = !existsSync(certPath) || !existsSync(keyPath);
  if (!refreshCertificate) {
    const certificate = new X509Certificate(await readFile(certPath));
    refreshCertificate = Date.parse(certificate.validTo) <= Date.now() + 60 * 60_000;
  }
  if (refreshCertificate) await runOpenSsl();
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
  const { authProvider, handle } = await createLocalFoundingIdentity(origin);
  let upstreamPort;
  let database;
  let platform;
  const listener = createServer({ key, cert }, (req, res) => {
    if (req.headers.host !== `${host}:${port}`) return sendMessage(res, 421, 'Use the local demo address.');
    const pathname = new URL(req.url, origin).pathname;
    if (pathname === '/api/leagues' || pathname.startsWith('/api/leagues/')) audit.noteLeagueRequest();
    if (pathname === localFoundingAuthorizationPath) {
      void handle(req, res).catch(() => {
        if (res.headersSent) res.destroy();
        else sendMessage(res, 500, 'Demo sign-in could not complete. Return to Creasecraft and try again.');
      });
      return;
    }
    if (!upstreamPort) return sendMessage(res, 503, 'The local demo is starting. Refresh in a moment.');
    forward(req, res, upstreamPort);
  });
  const closeListener = () => {
    if (!listener.listening) return Promise.resolve();
    return new Promise(resolve => { listener.close(resolve); listener.closeAllConnections(); });
  };
  try {
    await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(port, host, resolve); });
    database = await PGlite.create(join(directory, 'league-database'));
    const storage = audit.wrapStorage(await createPostgresStorage(database));
    await audit.writeInitialState(storage);
    platform = await createPlatform({
      storage, closeStorage: () => database.close(),
      secureCookies: true, authProvider, gameClock: createDemoGameClock(directory),
    });
    await platform.listen({ host, port: 0 });
    upstreamPort = platform.server.address().port;
    console.log(`Founding League demo ready at ${origin}/#league`);
    console.log('Run npm run demo:founding:open in a second terminal for the isolated, certificate-pinned browser.');
    const stop = () => void closeListener().then(() => platform.close());
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    await closeListener();
    if (platform) await platform.close();
    else if (database) await database.close();
    throw error;
  }
}

if (values['advance-to'] !== undefined || values['resume-clock']) {
  if (values.open || values['resume-clock'] && values['advance-to'] !== undefined) {
    throw new Error('Run --advance-to, --resume-clock and --open separately.');
  }
  if (!existsSync(certPath)) throw new Error('Start this local demo before adjusting its game clock.');
  const time = values['resume-clock'] ? await resumeDemoClock(directory) : await advanceDemoClock(directory, values['advance-to']);
  console.log(`Demo game time is ${new Date(time).toISOString()} (${values['resume-clock'] ? 'running' : 'held'}).`);
} else if (values.open) await openBrowser();
else await startDemo();
