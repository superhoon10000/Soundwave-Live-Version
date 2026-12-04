// Explicit one-time demo setup. Does not overwrite existing catalog or passwords.
import pg from 'pg';
import argon2 from 'argon2';
import { readFile } from 'node:fs/promises';
const { DEMO_USERNAME: username, DEMO_PASSWORD: password } = process.env;
if (!username || !/^[a-zA-Z0-9_-]{3,32}$/.test(username) || !password || password.length < 16) throw new Error('Provide a demo username and password (at least 16 characters)');
const db = new pg.Client();
await db.connect();
try {
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(49106, 1)');
  const { rows: [counts] } = await db.query('SELECT (SELECT count(*) FROM artists) AS artists, (SELECT count(*) FROM albums) AS albums, (SELECT count(*) FROM tracks) AS tracks');
  if (Object.values(counts).every(count => Number(count) === 0)) {
    await db.query(await readFile(new URL('../../database/seeds/20260915_ayu_catalog_seed.sql', import.meta.url), 'utf8'));
    console.log('Initial demo catalog inserted');
  } else {
    console.log('Existing catalog preserved');
  }
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  const inserted = await db.query("INSERT INTO users (username,password_hash,role) VALUES ($1,$2,'user') ON CONFLICT (username) DO NOTHING", [username,hash]);
  if (!inserted.rowCount) {
    const { rows: [user] } = await db.query('SELECT password_hash,role FROM users WHERE username=$1', [username]);
    if (user.role !== 'user' || !(await argon2.verify(user.password_hash,password))) throw new Error('Existing demo account differs; no changes made');
  }
  await db.query('COMMIT');
  console.log('Standard demo account ready');
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally { await db.end(); }
