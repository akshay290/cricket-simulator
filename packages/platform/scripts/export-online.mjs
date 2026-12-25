import { resolve } from 'node:path';
import { exportOnlineFiles } from '../server/online-files.mjs';
import { connectPostgres } from '../server/postgres.mjs';

const argument = process.argv[2];
if (!argument) throw new Error('Pass a new directory for the online save export.');
const destination = resolve(argument);
const database = await connectPostgres(process.env.DATABASE_URL);
try {
  const store = database.storage;
  await exportOnlineFiles(destination, store);
  console.log(`Exported ${store.rooms.size} rooms and ${store.leagues.size} leagues to a new directory.`);
} finally {
  await database.close();
}
