import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const edb = require('../../../packaging/cpanel/embedded-db.js');

describe('Nightly full backup: UAE midnight timing and the files copy', () => {
  it('reads the hour in UAE time whatever the server clock zone is (midnight Dubai = 20:00 UTC)', () => {
    expect(edb.zoned(new Date('2026-11-30T20:00:00Z'), 'Asia/Dubai')).toEqual({ day: '2026-12-01', hour: 0 });
    expect(edb.zoned(new Date('2026-11-30T19:59:00Z'), 'Asia/Dubai')).toEqual({ day: '2026-11-30', hour: 23 });
  });

  it('defaults to every night at 12:00 midnight UAE time, keeping 7 database copies; the next run is at 20:00 UTC', () => {
    const s = edb.schedule();
    expect(s).toMatchObject({ on: true, hour: 0, timeZone: 'Asia/Dubai', keep: 7 });
    expect(edb.nextRun(new Date('2026-11-30T10:00:00Z'))).toBe('2026-11-30T20:00:00.000Z');
    expect(edb.nextRun(new Date('2026-11-30T20:30:00Z'))).toBe('2026-12-01T20:00:00.000Z');
  });

  it('keeps one copy of all uploaded files: copies new and changed files only, removes deleted ones', () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-bk-')); const src = path.join(t, 'storage'); const dst = path.join(t, 'files');
    fs.mkdirSync(path.join(src, 'books', 'a'), { recursive: true });
    fs.writeFileSync(path.join(src, 'books', 'a', 'book.pdf'), 'pdf-1'); fs.writeFileSync(path.join(src, 'photo.jpg'), 'jpg');
    expect(edb.syncFiles(src, dst)).toMatchObject({ files: 2, copied: 2, removed: 0 });
    expect(fs.readFileSync(path.join(dst, 'books', 'a', 'book.pdf'), 'utf8')).toBe('pdf-1');
    expect(edb.syncFiles(src, dst)).toMatchObject({ files: 2, copied: 0 }); // nothing new: nothing copied
    fs.writeFileSync(path.join(src, 'books', 'a', 'book.pdf'), 'pdf-2-longer'); fs.rmSync(path.join(src, 'photo.jpg'));
    expect(edb.syncFiles(src, dst)).toMatchObject({ files: 1, copied: 1, removed: 1 });
    expect(fs.readFileSync(path.join(dst, 'books', 'a', 'book.pdf'), 'utf8')).toBe('pdf-2-longer');
    expect(fs.existsSync(path.join(dst, 'photo.jpg'))).toBe(false);
    fs.rmSync(t, { recursive: true, force: true });
  });
});
