import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb } from './src/db.js';
import { createApp } from './src/app.js';

const path = process.env.DB_PATH || 'data/press.db';
mkdirSync(dirname(path), { recursive: true });
const db = openDb(path);
const app = createApp(db, { setupCode: process.env.SETUP_CODE, trustProxy: process.env.TRUST_PROXY });
const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Printing press system: http://localhost:${port}`);
  if (app.locals.needsSetup()) console.log(`First-run setup code: ${app.locals.setupCode}`);
});
