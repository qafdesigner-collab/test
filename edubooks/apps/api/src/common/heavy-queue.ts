import { Logger } from '@nestjs/common';

/**
 * One line for heavy background work (making PDFs smaller, reading a book's text, OCR, video compression).
 * When many books are uploaded together, each job waits for the one before it to finish, so a small server
 * is never asked to run dozens of Ghostscript / OCR processes at the same time.
 * HEAVY_JOBS=2 lets two run side by side on a bigger server.
 */
const LIMIT = Math.max(1, Number(process.env.HEAVY_JOBS || 1));
const log = new Logger('HeavyQueue');
let running = 0;
const waiting: { label: string; go: () => void }[] = [];

export function heavyQueueStatus() { return { running, waiting: waiting.length, limit: LIMIT, next: waiting.slice(0, 5).map((w) => w.label) }; }

export async function heavy<T>(label: string, job: () => Promise<T>): Promise<T> {
  if (running >= LIMIT) {
    if (waiting.length && waiting.length % 5 === 0) log.log(`${waiting.length} jobs waiting`);
    await new Promise<void>((go) => waiting.push({ label, go })); // the finishing job hands its place over (running stays the same)
  } else running++;
  try { return await job(); }
  finally {
    const next = waiting.shift();
    if (next) next.go(); else running--;
  }
}
