import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { StartupError } from '../src/bootstrap/startupError.js';
import { runMigrations, verifyMigrations } from '../src/db/migrate.js';

const appUser = 'valetudo_app';
const envPath = '.env';
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1']);

class SetupError extends Error {}

// Match complete dotenv assignments so unrelated multiline values stay intact.
const envAssignment = /^[ \t]*(?:export[ \t]+)?([\w.-]+)(?:[ \t]*=[ \t]*|:[ \t]+)(?:'(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`|[^\r\n]*)[^\r\n]*(?:\r?\n|$)/gm;

async function saveRuntimeEnv(original, password) {
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const values = new Map([['DB_USER', appUser], ['DB_PASSWORD', password]]);
  let updated = original.replace(envAssignment, (entry, key) => {
    if (key === 'MYSQL_ROOT_PASSWORD') return '';
    if (key !== 'DB_USER' && key !== 'DB_PASSWORD') return entry;
    if (!values.has(key)) return '';
    const line = `${key}=${values.get(key)}${newline}`;
    values.delete(key);
    return line;
  });
  for (const [key, value] of values) {
    if (updated && !updated.endsWith('\n')) updated += newline;
    updated += `${key}=${value}${newline}`;
  }
  const config = dotenv.parse(updated);
  if (config.DB_USER !== appUser || config.DB_PASSWORD !== password || 'MYSQL_ROOT_PASSWORD' in config) {
    throw new SetupError('Could not safely replace the database settings in server/.env.');
  }

  const tempPath = `${envPath}.${randomBytes(12).toString('hex')}.tmp`;
  try {
    await writeFile(tempPath, updated, { flag: 'wx', mode: 0o600 });
    if (await readFile(envPath, 'utf8') !== original) {
      throw new SetupError('server/.env changed while setup was running. Run setup again.');
    }
    await rename(tempPath, envPath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
}

async function rootOptions(options) {
  const compose = await readFile('../.env').catch(error => {
    if (error.code === 'ENOENT') throw new SetupError('Set MYSQL_ROOT_PASSWORD in the repository-root .env first.');
    throw error;
  });
  const { MYSQL_ROOT_PASSWORD: password } = dotenv.parse(compose);
  if (!password) throw new SetupError('Set MYSQL_ROOT_PASSWORD in the repository-root .env first.');
  return { ...options, user: 'root', password };
}

async function ensureMigrations(runtime, options) {
  try {
    await verifyMigrations(runtime);
    return;
  } catch (error) {
    if (!(error instanceof StartupError) && error.code !== 'ER_NO_SUCH_TABLE') throw error;
  }
  const pool = mysql.createPool({ ...await rootOptions(options), connectionLimit: 1 });
  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
  await verifyMigrations(runtime);
}

async function provision(original, options, connectRuntime) {
  if (process.env.DB_USER !== undefined || process.env.DB_PASSWORD !== undefined) {
    throw new SetupError('Remove DB_USER and DB_PASSWORD from the current PowerShell environment so npm start can use server/.env.');
  }
  const admin = await mysql.createConnection(await rootOptions(options));
  let identity;
  let created = false;
  try {
    const [[{ clientHost, partialRevokes }]] = await admin.query(
      "SELECT SUBSTRING_INDEX(USER(), '@', -1) AS clientHost, @@GLOBAL.partial_revokes AS partialRevokes",
    );
    if (!/^[a-zA-Z0-9.:-]+$/.test(clientHost)) throw new SetupError('MySQL returned an unsupported client hostname.');
    identity = `${admin.escape(appUser)}@${admin.escape(clientHost)}`;
    const [existing] = await admin.execute('SELECT 1 FROM mysql.user WHERE User = ? AND Host = ?', [appUser, clientHost]);
    if (existing.length) throw new SetupError('valetudo_app already exists for this host. Set its current password in server/.env and rerun setup.');

    const password = `${randomBytes(32).toString('base64url')}aA1!`;
    await admin.query(`CREATE USER ${identity} IDENTIFIED BY ?`, [password]);
    created = true;
    // With partial_revokes off, MySQL treats underscores and percent signs as grant wildcards.
    const database = partialRevokes ? options.database : options.database.replace(/[%_]/g, '\\$&');
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${admin.escapeId(database, true)}.* TO ${identity}`);

    const runtime = await connectRuntime(password);
    try {
      await ensureMigrations(runtime, options);
    } finally {
      await runtime.end();
    }
    await saveRuntimeEnv(original, password);
  } catch (error) {
    if (created) {
      try {
        await admin.query(`DROP USER ${identity}`);
      } catch {
        throw new SetupError('Setup failed and cleanup could not remove the newly created valetudo_app account. Ask the local database administrator to review it before rerunning.');
      }
    }
    throw error;
  } finally {
    await admin.end();
  }
  console.log('[setup] Created valetudo_app and updated server/.env.');
}

async function setup() {
  const original = await readFile(envPath, 'utf8');
  const config = dotenv.parse(original);
  const effective = { ...config, ...process.env };
  const options = {
    host: effective.DB_HOST || '127.0.0.1',
    port: Number(effective.DB_PORT) || 3307,
    database: effective.DB_NAME || 'valetudo_healthlink',
    connectTimeout: 5000,
  };
  if (!loopbackHosts.has(options.host.toLowerCase())) throw new SetupError('This script is for a local MySQL instance. Check DB_HOST in server/.env.');
  if (['DB_HOST', 'DB_PORT', 'DB_NAME'].some(key => effective[key] !== config[key])) {
    throw new SetupError('Remove shell overrides for DB_HOST, DB_PORT, and DB_NAME so setup and server/.env target the same database.');
  }
  const connectRuntime = password => mysql.createConnection({ ...options, user: appUser, password });
  if (effective.DB_USER === appUser && effective.DB_PASSWORD) {
    const runtime = await connectRuntime(effective.DB_PASSWORD).catch(error => {
      if (error.code !== 'ER_ACCESS_DENIED_ERROR') throw error;
    });
    if (runtime) {
      try {
        await ensureMigrations(runtime, options);
        console.log('[setup] Existing valetudo_app credentials and migrations verified.');
      } finally {
        await runtime.end();
      }
      return;
    }
  }
  await provision(original, options, connectRuntime);
}

try {
  await setup();
} catch (error) {
  // MySQL errors may include SQL containing passwords. Print only safe details.
  const detail = error instanceof SetupError || error instanceof StartupError ? error.message : error.code || error.name;
  console.error(`[setup] ${detail}`);
  process.exitCode = 1;
}
