/*
 * Built-in PostgreSQL for hosting that offers no PostgreSQL (for example MySQL-only cPanel plans).
 * The server runs from the app folder, listens ONLY on a private Unix socket (no network port),
 * and keeps its data in ./pgdata. Row-level security and the two-role setup work exactly as with
 * an external PostgreSQL server.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'pgdata');
const RUN = path.join(ROOT, 'run');           // socket directory
const LOGS = path.join(ROOT, 'logs');
const BACKUPS = path.join(ROOT, 'backups');
const RESTORE = path.join(ROOT, 'restore');
const PORT = 5432;                              // only names the socket file; no TCP listener
/** Admin (superuser) of the built-in database; chosen in the install wizard. */
const superUser = () => process.env.PG_SUPER_USER || 'edubooks_super';

function binDir() {
  const dir = path.join(ROOT, 'node_modules', '@embedded-postgres', `${os.platform()}-${os.arch()}`, 'native', 'bin');
  if (!fs.existsSync(path.join(dir, 'postgres'))) throw new Error(`Built-in PostgreSQL is not installed for ${os.platform()}-${os.arch()}. Click "Run NPM Install" in Setup Node.js App.`);
  return dir;
}

function exec(file, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${path.basename(file)}: ${(stderr || stdout || err.message).trim().split('\n').slice(-4).join(' | ')}`));
      resolve(stdout.trim());
    });
  });
}
const bin = (name, args, opts) => exec(path.join(binDir(), name), args, opts);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Connection string over the private socket. */
function url(user, pass, db = 'edubooks') {
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@localhost:${PORT}/${db}?host=${encodeURIComponent(RUN)}`;
}

const SERVER_OPTS = [
  "-c listen_addresses=''", `-c unix_socket_directories='${RUN}'`, `-c port=${PORT}`, "-c unix_socket_permissions=0700",
  '-c shared_buffers=32MB', '-c max_connections=40', '-c dynamic_shared_memory_type=mmap', '-c huge_pages=off',
  '-c max_wal_size=256MB', '-c log_min_messages=warning', "-c log_line_prefix='%m [%p] '",
].join(' ');

/** Removes lock files left by a crash or server reboot (postgres refuses to start if their PID now belongs to another process). */
function clearStaleLocks() {
  for (const f of [path.join(DATA, 'postmaster.pid'), path.join(RUN, `.s.PGSQL.${PORT}.lock`)]) {
    if (!fs.existsSync(f)) continue;
    const pid = Number(fs.readFileSync(f, 'utf8').split('\n')[0]);
    let alive = false;
    try { alive = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('postgres'); } catch { alive = false; }
    if (!alive) fs.rmSync(f, { force: true });
  }
}

async function canConnect(superPass) {
  const { Client } = require('pg');
  const c = new Client({ connectionString: url(superUser(), superPass, 'postgres'), connectionTimeoutMillis: 3000 });
  try { await c.connect(); await c.query('SELECT 1'); return true; } catch { return false; } finally { await c.end().catch(() => {}); }
}

/** Starts the server if it is not already running (several app processes may share it). */
async function ensureRunning(superPass) {
  if (await canConnect(superPass)) return;
  fs.mkdirSync(RUN, { recursive: true, mode: 0o700 }); fs.mkdirSync(LOGS, { recursive: true });
  clearStaleLocks();
  try {
    // detached: postgres gets its own session, so it is not killed together with one app process
    await bin('pg_ctl', ['-D', DATA, '-l', path.join(LOGS, 'postgres.log'), '-o', SERVER_OPTS, '-w', '-t', '60', 'start'], { detached: true });
  } catch (e) {
    // Another app process may have started it at the same moment.
    for (let i = 0; i < 20; i++) { if (await canConnect(superPass)) return; await sleep(500); }
    throw new Error(`The built-in database could not start: ${e.message}. See logs/postgres.log`);
  }
  for (let i = 0; i < 40; i++) { if (await canConnect(superPass)) return; await sleep(250); }
  throw new Error('The built-in database started but does not accept connections. See logs/postgres.log');
}

async function stop() {
  if (!fs.existsSync(path.join(DATA, 'postmaster.pid'))) return;
  await bin('pg_ctl', ['-D', DATA, '-m', 'fast', '-w', '-t', '60', 'stop']).catch(() => undefined);
}

/** Preflight checks for the built-in database. */
async function check() {
  const out = []; const add = (level, text) => out.push({ level, text });
  if (typeof process.getuid === 'function' && process.getuid() === 0) add('err', 'The app runs as "root". PostgreSQL refuses to run as root. On cPanel this never happens; on a VPS run the app as a normal user.');
  try { add('ok', `Built-in database: ${await bin('postgres', ['--version'])}`); }
  catch (e) { add('err', `Built-in database cannot run on this server: ${e.message}`); }
  try { await exec('tar', ['--version']); add('ok', 'tar is available (used for backups)'); } catch { add('warn', '"tar" is not available, so automatic backups are off. Use cPanel Backup instead.'); }
  try {
    const s = fs.statfsSync(ROOT); const freeMb = (s.bavail * s.bsize) / 1048576;
    add(freeMb > 1024 ? 'ok' : 'warn', `Free disk space: ${Math.round(freeMb)} MB${freeMb > 1024 ? '' : ' — at least 1 GB is recommended'}`);
  } catch { /* statfs not supported */ }
  if (fs.existsSync(DATA) && !fs.existsSync(path.join(ROOT, 'install.lock'))) add('warn', 'An unfinished earlier installation was found. It will be set aside (pgdata-unfinished-…) and a new database created.');
  return out;
}

/** Creates the database cluster, the owner and app roles, the database and extensions. Returns the passwords. */
async function create(opts = {}) {
  if (opts.superUser) {
    if (!/^[a-z_][a-z0-9_]{2,40}$/.test(opts.superUser) || ['edubooks', 'edubooks_app', 'postgres'].includes(opts.superUser)) throw new Error('Database username: 3–40 lowercase letters, digits or underscores (not edubooks, edubooks_app or postgres)');
    process.env.PG_SUPER_USER = opts.superUser;
  }
  if (fs.existsSync(DATA)) { await stop(); fs.renameSync(DATA, `${DATA}-unfinished-${Date.now()}`); }
  const pw = () => crypto.randomBytes(24).toString('base64url');
  const superPass = opts.superPass || pw(), ownerPass = pw(), appPass = pw();
  const pwFile = path.join(os.tmpdir(), `eb-${crypto.randomBytes(6).toString('hex')}`);
  fs.writeFileSync(pwFile, superPass + '\n', { mode: 0o600 });
  try {
    await bin('initdb', ['-D', DATA, '-U', superUser(), `--pwfile=${pwFile}`, '--auth-local=scram-sha-256', '--auth-host=reject', '-E', 'UTF8', '--locale=C', '--no-instructions'], { timeout: 300_000 });
  } finally { fs.rmSync(pwFile, { force: true }); }
  fs.chmodSync(DATA, 0o700);
  await ensureRunning(superPass);
  const { Client } = require('pg');
  const admin = new Client({ connectionString: url(superUser(), superPass, 'postgres') });
  await admin.connect();
  try {
    await admin.query(`CREATE ROLE edubooks LOGIN PASSWORD '${ownerPass}'`);
    await admin.query(`CREATE ROLE edubooks_app LOGIN PASSWORD '${appPass}' NOBYPASSRLS`);
    await admin.query('CREATE DATABASE edubooks OWNER edubooks');
  } finally { await admin.end(); }
  const db = new Client({ connectionString: url(superUser(), superPass, 'edubooks') });
  await db.connect();
  try {
    await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS citext');
    await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  } finally { await db.end(); }
  return { superUser: superUser(), superPass, ownerPass, appPass };
}

/**
 * Consistent backup: the database pauses for a few seconds while its folder is archived.
 * Book PDFs and uploads (./storage) are never changed once written, so the normal cPanel
 * home-folder backup copies them safely; they are not repeated here.
 */
async function backup(superPass, keep = Number(process.env.BACKUP_KEEP || 7)) {
  fs.mkdirSync(BACKUPS, { recursive: true, mode: 0o700 });
  const lock = path.join(BACKUPS, '.running');
  let fd;
  try { fd = fs.openSync(lock, 'wx'); } catch {
    // another app process is doing it — unless that process is gone (e.g. it restarted during an update)
    let pid = 0; try { pid = Number(fs.readFileSync(lock, 'utf8').trim()) || 0; } catch { /* unreadable */ }
    let alive = false; if (pid) { try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; } }
    const young = Date.now() - fs.statSync(lock).mtimeMs < 30 * 60_000;
    if (young && (alive || (!pid && Date.now() - fs.statSync(lock).mtimeMs < 5 * 60_000))) return null;
    fs.rmSync(lock, { force: true }); fd = fs.openSync(lock, 'wx');
  }
  fs.writeSync(fd, String(process.pid));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z');
  const file = path.join(BACKUPS, `edubooks-db-${stamp}.tar.gz`);
  try {
    await stop();
    try { await exec('tar', ['-czf', file, '-C', ROOT, '--exclude=pgdata/postmaster.pid', '--exclude=pgdata/pg_dynshmem/*', 'pgdata'], { timeout: 30 * 60_000 }); }
    finally { await ensureRunning(superPass); }
    fs.chmodSync(file, 0o600);
    const all = fs.readdirSync(BACKUPS).filter((f) => /^edubooks-db-.*\.tar\.gz$/.test(f)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(BACKUPS, old), { force: true });
    return file;
  } finally { fs.closeSync(fd); fs.rmSync(lock, { force: true }); }
}

/**
 * Restore: put ONE backup file (edubooks-db-….tar.gz) into the "restore" folder and restart the app.
 * The current database is kept as pgdata-before-restore-… in case you need it.
 */
async function restoreIfRequested(superPassForCheck) {
  if (!fs.existsSync(RESTORE)) return null;
  const files = fs.readdirSync(RESTORE).filter((f) => f.endsWith('.tar.gz'));
  if (!files.length) return null;
  if (files.length > 1) throw new Error('Put exactly one backup file into the "restore" folder.');
  const src = path.join(RESTORE, files[0]);
  const listing = await exec('tar', ['-tzf', src]);
  if (!listing.split('\n').some((l) => l.replace(/^\.\//, '') === 'pgdata/PG_VERSION')) throw new Error(`${files[0]} is not an EduBooks database backup.`);
  await stop();
  const keepAs = `${DATA}-before-restore-${Date.now()}`;
  if (fs.existsSync(DATA)) fs.renameSync(DATA, keepAs);
  try {
    await exec('tar', ['-xzf', src, '-C', ROOT], { timeout: 30 * 60_000 });
    fs.chmodSync(DATA, 0o700);
    fs.rmSync(path.join(DATA, 'postmaster.pid'), { force: true });
    await ensureRunning(superPassForCheck);
  } catch (e) {
    fs.rmSync(DATA, { recursive: true, force: true });
    if (fs.existsSync(keepAs)) fs.renameSync(keepAs, DATA);
    throw new Error(`Restore failed, the previous database was put back: ${e.message}`);
  }
  fs.renameSync(src, path.join(RESTORE, `restored-${files[0]}.done`));
  return { restored: files[0], previous: path.basename(keepAs) };
}

// ---------- nightly full backup ----------
// Every night (default 12:00 midnight UAE time) everything is saved:
//  - the database (all schools, users, classes, homework, results, messages …): one snapshot per night,
//    the last few nights are kept (default 7) and older ones are removed, so backups never pile up;
//  - all uploaded files (book PDFs, flipbooks, videos, audio, pictures, photos …): one copy in backups/files,
//    brought up to date each night (only new and changed files are copied);
//  - the settings file (.env, with the database passwords needed to restore): backups/settings.env.
const SCHEDULE = path.join(BACKUPS, 'schedule.json');
const LAST = path.join(BACKUPS, 'last.json');
const FILES_COPY = path.join(BACKUPS, 'files');
const DEFAULTS = { on: true, hour: 0, timeZone: 'Asia/Dubai', keep: 7 };
const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function schedule() {
  const s = { ...DEFAULTS, ...(readJsonFile(SCHEDULE) || {}) };
  if (process.env.BACKUP_HOUR === 'off' && !fs.existsSync(SCHEDULE)) s.on = false;
  try { new Intl.DateTimeFormat('en', { timeZone: s.timeZone }); } catch { s.timeZone = DEFAULTS.timeZone; }
  s.hour = Math.min(23, Math.max(0, Math.floor(Number(s.hour) || 0))); s.keep = Math.min(30, Math.max(1, Math.floor(Number(s.keep) || 7)));
  return s;
}
function setSchedule(v) {
  const s = { ...schedule(), ...v };
  fs.mkdirSync(BACKUPS, { recursive: true, mode: 0o700 });
  fs.writeFileSync(SCHEDULE, JSON.stringify({ on: !!s.on, hour: s.hour, timeZone: s.timeZone, keep: s.keep }, null, 2), { mode: 0o600 });
  return schedule();
}
/** Date and hour in a time zone (e.g. Asia/Dubai), whatever the server's own clock zone is. */
function zoned(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
/** When the next nightly backup will run (searching hour by hour; a time zone without DST changes keeps it simple). */
function nextRun(now = new Date()) {
  const s = schedule(); if (!s.on) return null;
  const t = new Date(now); t.setUTCMinutes(0, 0, 0);
  for (let i = 0; i < 49; i++) { t.setUTCHours(t.getUTCHours() + (i ? 1 : 0)); const z = zoned(t, s.timeZone); if (z.hour === s.hour && t > now && !fs.existsSync(path.join(BACKUPS, `.done-${z.day}`))) return t.toISOString(); }
  return null;
}

/** Brings backups/files up to date with storage/: copies new and changed files, removes files that were deleted. */
function syncFiles(src, dst) {
  let copied = 0, files = 0, bytes = 0, removed = 0;
  const walk = (a, b) => {
    fs.mkdirSync(b, { recursive: true, mode: 0o700 });
    const have = new Set();
    for (const e of fs.readdirSync(a, { withFileTypes: true })) {
      const from = path.join(a, e.name), to = path.join(b, e.name); have.add(e.name);
      if (e.isDirectory()) { walk(from, to); continue; }
      if (!e.isFile()) continue;
      const st = fs.statSync(from); files++; bytes += st.size;
      let same = false; try { const o = fs.statSync(to); same = o.size === st.size && Math.abs(o.mtimeMs - st.mtimeMs) < 1000; } catch { /* new */ }
      if (same) continue;
      fs.copyFileSync(from, to); fs.utimesSync(to, st.atime, st.mtime); copied++;
    }
    for (const name of fs.readdirSync(b)) if (!have.has(name)) { fs.rmSync(path.join(b, name), { recursive: true, force: true }); removed++; }
  };
  if (fs.existsSync(src)) walk(src, dst); else fs.mkdirSync(dst, { recursive: true, mode: 0o700 });
  return { files, bytes, copied, removed };
}

let fullRunning = false;
/** The full backup: database snapshot + all uploaded files + settings. Writes backups/last.json with the result. */
async function fullBackup(superPass, log = () => {}, why = 'nightly') {
  if (fullRunning) return null;
  fullRunning = true; const t0 = Date.now(); const s = schedule();
  const result = { at: new Date().toISOString(), why, ok: false };
  try {
    const db = await backup(superPass, s.keep);
    if (!db) throw new Error('Another backup is running right now');
    result.database = { file: path.basename(db), bytes: fs.statSync(db).size };
    const storage = process.env.STORAGE_DIR || path.join(ROOT, 'storage');
    result.files = syncFiles(storage, FILES_COPY);
    const env = path.join(ROOT, '.env');
    if (fs.existsSync(env)) { fs.copyFileSync(env, path.join(BACKUPS, 'settings.env')); fs.chmodSync(path.join(BACKUPS, 'settings.env'), 0o600); }
    result.ok = true;
    log('info', `Full backup done: database ${result.database.file}, ${result.files.files} files (${result.files.copied} new or changed)`);
  } catch (e) {
    result.error = e.message; log('error', `Backup failed: ${e.message}`);
  } finally {
    result.seconds = Math.round((Date.now() - t0) / 1000);
    try { fs.mkdirSync(BACKUPS, { recursive: true, mode: 0o700 }); fs.writeFileSync(LAST, JSON.stringify(result, null, 2), { mode: 0o600 }); } catch { /* ignore */ }
    fullRunning = false;
  }
  return result;
}

/** What the super admin sees: the schedule, the last result, the database snapshots and the files copy. */
function backupStatus() {
  const snaps = fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS).filter((f) => /^edubooks-db-.*\.tar\.gz$/.test(f)).sort().reverse()
    .map((f) => { const st = fs.statSync(path.join(BACKUPS, f)); return { name: f, bytes: st.size, at: st.mtime.toISOString() }; }) : [];
  return { schedule: schedule(), next: nextRun(), running: fullRunning, last: readJsonFile(LAST), snapshots: snaps, hasFiles: fs.existsSync(FILES_COPY), hasSettings: fs.existsSync(path.join(BACKUPS, 'settings.env')) };
}

/** Runs the full backup once a night at the chosen hour in the chosen time zone (default 12:00 midnight UAE time). */
function scheduleBackups(superPass, log) {
  const tick = async () => {
    const s = schedule(); if (!s.on) return;
    const z = zoned(new Date(), s.timeZone);
    if (z.hour !== s.hour) return;
    const today = path.join(BACKUPS, `.done-${z.day}`);
    if (fs.existsSync(today)) return;
    const r = await fullBackup(superPass, log, 'nightly');
    if (r?.ok) {
      fs.writeFileSync(today, '');
      for (const f of fs.readdirSync(BACKUPS)) if (/^\.done-/.test(f) && f !== path.basename(today)) fs.rmSync(path.join(BACKUPS, f), { force: true });
    }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 5 * 60_000).unref();
}

/** Restarts the database if the host stopped it while the app keeps running (skipped while a backup runs). */
function watchdog(superPass, log) {
  setInterval(async () => {
    const lock = path.join(BACKUPS, '.running');
    if (fs.existsSync(lock) && Date.now() - fs.statSync(lock).mtimeMs < 30 * 60_000) return;
    if (await canConnect(superPass)) return;
    try { await ensureRunning(superPass); log('warn', 'The built-in database had stopped and was restarted'); }
    catch (e) { log('error', e.message); }
  }, 30_000).unref();
}

module.exports = { watchdog, url, check, create, ensureRunning, stop, backup, fullBackup, backupStatus, setSchedule, schedule, nextRun, syncFiles, zoned, restoreIfRequested, scheduleBackups, DATA, BACKUPS, RESTORE, superUser };
