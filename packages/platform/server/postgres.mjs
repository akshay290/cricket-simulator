import pg from 'pg';
import { createAccountStore } from './accounts-store.mjs';

const { Client } = pg;
const snapshotTable = `
  CREATE TABLE IF NOT EXISTS creasecraft_snapshots (
    kind text NOT NULL CHECK (kind IN ('room', 'league')),
    code text NOT NULL CHECK (code ~ '^[A-F0-9]{10}$'),
    payload json NOT NULL,
    PRIMARY KEY (kind, code)
  )
`;

export async function createPostgresStorage(connection) {
  await connection.query(snapshotTable);
  const rooms = new Map();
  const leagues = new Map();
  const { rows } = await connection.query('SELECT kind, code, payload FROM creasecraft_snapshots');
  for (const row of rows) {
    const entries = row.kind === 'league' ? leagues : rooms;
    const snapshot = row.payload;
    if (!snapshot || snapshot.code !== row.code || !Number.isSafeInteger(snapshot.revision)) {
      throw new Error('A PostgreSQL game snapshot is invalid.');
    }
    entries.set(row.code, snapshot);
  }

  return {
    rooms,
    leagues,
    openAccountStore: () => createAccountStore(connection),
    async write(kind, snapshot) {
      await connection.query(`
        INSERT INTO creasecraft_snapshots (kind, code, payload) VALUES ($1, $2, $3)
        ON CONFLICT (kind, code) DO UPDATE SET payload = excluded.payload
      `, [kind, snapshot.code, JSON.stringify(snapshot)]);
    },
    async removeRoom(code) {
      await connection.query('DELETE FROM creasecraft_snapshots WHERE kind = $1 AND code = $2', ['room', code]);
    },
    async importFiles(entries) {
      const counts = { imported: 0, alreadyPresent: 0 };
      await connection.query('BEGIN');
      try {
        for (const [kind, source] of [['room', entries.rooms], ['league', entries.leagues]]) {
          for (const [code, snapshot] of source) {
            const serialized = JSON.stringify(snapshot);
            const existing = await connection.query(
              'SELECT payload::text AS data FROM creasecraft_snapshots WHERE kind = $1 AND code = $2',
              [kind, code],
            );
            if (existing.rows.length > 0) {
              if (existing.rows[0].data !== serialized) {
                throw new Error(`The ${kind} ${code} already has a different PostgreSQL snapshot.`);
              }
              counts.alreadyPresent++;
            } else {
              await connection.query(
                'INSERT INTO creasecraft_snapshots (kind, code, payload) VALUES ($1, $2, $3)',
                [kind, code, serialized],
              );
              counts.imported++;
            }
          }
        }
        await connection.query('COMMIT');
      } catch (error) {
        await connection.query('ROLLBACK');
        throw error;
      }
      return counts;
    },
  };
}

export async function connectPostgres(connectionString) {
  if (!connectionString) throw new Error('Set DATABASE_URL for the Creasecraft PostgreSQL database.');
  const connection = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 7000 });
  connection.on('error', error => console.error(`PostgreSQL connection interrupted (${error.code ?? error.name}).`));
  await connection.connect();
  try {
    const lock = await connection.query('SELECT pg_try_advisory_lock($1, $2) AS acquired', [21405, 8726]);
    if (!lock.rows[0]?.acquired) throw new Error('Another Creasecraft instance is using this database.');
    const storage = await createPostgresStorage(connection);
    return { storage, close: () => connection.end() };
  } catch (error) {
    await connection.end();
    throw error;
  }
}
