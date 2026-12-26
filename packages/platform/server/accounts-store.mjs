import { randomUUID } from 'node:crypto';

export async function createAccountStore(connection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS creasecraft_accounts (
      id uuid PRIMARY KEY,
      issuer text NOT NULL,
      subject text NOT NULL,
      display_name text NOT NULL,
      email text NOT NULL,
      UNIQUE (issuer, subject)
    )
  `);
  await connection.query(`
    CREATE TABLE IF NOT EXISTS creasecraft_sessions (
      token_hash text PRIMARY KEY,
      account_id uuid NOT NULL REFERENCES creasecraft_accounts(id) ON DELETE CASCADE,
      expires_at bigint NOT NULL
    )
  `);
  await connection.query('CREATE INDEX IF NOT EXISTS creasecraft_sessions_expiry ON creasecraft_sessions(expires_at)');
  await connection.query(`
    CREATE TABLE IF NOT EXISTS creasecraft_login_flows (
      token_hash text PRIMARY KEY,
      expires_at bigint NOT NULL,
      state text NOT NULL,
      nonce text NOT NULL,
      verifier text NOT NULL,
      return_to text NOT NULL
    )
  `);
  await connection.query('CREATE INDEX IF NOT EXISTS creasecraft_login_flows_expiry ON creasecraft_login_flows(expires_at)');
  return {
    async saveFlow(tokenHash, flow, now) {
      await connection.query('DELETE FROM creasecraft_login_flows WHERE expires_at <= $1', [now]);
      await connection.query(`
        INSERT INTO creasecraft_login_flows (token_hash, expires_at, state, nonce, verifier, return_to)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [tokenHash, flow.expiresAt, flow.state, flow.nonce, flow.verifier, flow.returnTo]);
    },
    async takeFlow(tokenHash, state, now) {
      const { rows } = await connection.query(`
        DELETE FROM creasecraft_login_flows
        WHERE token_hash = $1 AND state = $2 AND expires_at > $3
        RETURNING state, nonce, verifier, return_to AS "returnTo"
      `, [tokenHash, state, now]);
      return rows[0] ?? null;
    },
    async createSession(account, tokenHash, previousHash, expiresAt, now) {
      await connection.query('DELETE FROM creasecraft_sessions WHERE expires_at <= $1', [now]);
      await connection.query(`
        WITH account AS (
          INSERT INTO creasecraft_accounts (id, issuer, subject, display_name, email)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (issuer, subject) DO UPDATE
          SET display_name = excluded.display_name, email = excluded.email
          RETURNING id
        ), replaced AS (
          DELETE FROM creasecraft_sessions WHERE token_hash = $6
        )
        INSERT INTO creasecraft_sessions (token_hash, account_id, expires_at)
        SELECT $7, account.id, $8 FROM account
      `, [randomUUID(), account.issuer, account.subject, account.displayName, account.email,
        previousHash, tokenHash, expiresAt]);
    },
    async findAccount(tokenHash, now) {
      const { rows } = await connection.query(`
        SELECT account.id, account.display_name AS "displayName", account.email AS email
        FROM creasecraft_sessions AS session
        JOIN creasecraft_accounts AS account ON account.id = session.account_id
        WHERE session.token_hash = $1 AND session.expires_at > $2
      `, [tokenHash, now]);
      return rows[0] ? { ...rows[0], emailVerified: true } : null;
    },
    async revoke(tokenHash) {
      await connection.query('DELETE FROM creasecraft_sessions WHERE token_hash = $1', [tokenHash]);
    },
  };
}
