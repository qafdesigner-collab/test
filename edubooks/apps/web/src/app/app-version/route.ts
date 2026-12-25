import { readFileSync } from 'fs';
import path from 'path';

/** The build this server is running. Open apps remember it and offer "Update now" when it changes. */
export const dynamic = 'force-dynamic';
let build = '';
function current() {
  if (!build) { try { build = readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim(); } catch { build = process.env.KG_SERVER_BUILD ?? ''; } }
  return build;
}
export function GET() {
  return Response.json({ build: current() }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
}
