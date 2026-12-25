import { readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectPostgres } from '../server/postgres.mjs';
import gameServer from '../../../server.js';

const argument = process.argv[2];
if (!argument) throw new Error('Pass the path to the existing online-data directory.');
const source = resolve(argument);
if (!(await stat(source)).isDirectory()) throw new Error('The import source must be an online-data directory.');
if ((await readdir(source)).includes('.export-in-progress')) throw new Error('The online-data export is incomplete.');
const entries = gameServer.readOnlineFiles(source, { strict: true });
const database = await connectPostgres(process.env.DATABASE_URL);
try {
  const result = await database.storage.importFiles(entries);
  console.log(`Imported ${result.imported} snapshots. ${result.alreadyPresent} identical snapshots already existed.`);
} finally {
  await database.close();
}
