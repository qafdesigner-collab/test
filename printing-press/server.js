import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openDb } from './src/db.js';
import { createApp } from './src/app.js';

const path = process.env.DB_PATH || 'data/press.db';
mkdirSync(dirname(path), { recursive: true });
const db = openDb(path);
const app = createApp(db, { setupCode: process.env.SETUP_CODE, trustProxy: process.env.TRUST_PROXY, filesDir: process.env.FILES_DIR || join(dirname(path), 'files') });
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`Printing press system: http://localhost:${port}`);
  if (app.locals.needsSetup()) console.log(`First-run setup code: ${app.locals.setupCode}`);
});
// Alerts and messages, once a minute.
setInterval(app.locals.tick, 60e3).unref();
setTimeout(app.locals.tick, 3e3).unref();
server.requestTimeout = 60 * 60e3; // a 150 MB mockup on a slow line takes longer than Node's 5 minute default
