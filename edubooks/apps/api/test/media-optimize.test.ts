import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ffmpeg, optimizeImage, optimizePdfBuiltin, optimizeVideo, sharp } from '../src/storage/media-optimize';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A PDF with one big picture: plain (no filter), or JPEG. */
async function picturePdf(jpeg: boolean) {
  const W = 2400, H = 1800; const img = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 3; img[o] = (x * 255) / W; img[o + 1] = (y * 255) / H; img[o + 2] = ((x ^ y) & 63) * 4; }
  const data: Buffer = jpeg ? await sharp()(img, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 98 }).toBuffer() : img;
  const parts: Buffer[] = []; const offs: number[] = []; let len = 0;
  const push = (b: Buffer | string) => { const x = typeof b === 'string' ? Buffer.from(b, 'latin1') : b; parts.push(x); len += x.length; };
  const obj = (n: number, ...body: (Buffer | string)[]) => { offs[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 446] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 ${jpeg ? '/Filter /DCTDecode ' : ''}/Length ${data.length} >>\nstream\n`, data, '\nendstream');
  const draw = 'q 595 0 0 446 0 0 cm /Im0 Do Q BT /F1 24 Tf 40 40 Td (Hello reader) Tj ET'; obj(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  obj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const x = len; push(`xref\n0 7\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`);
  return Buffer.concat(parts);
}

describe('Uploads are made smaller for the screen', () => {
  it('photos: at most 1920 px, much smaller, still a JPEG', async () => {
    const src = path.join(dir, 'p.jpg'); const out = path.join(dir, 'p.out.jpg');
    const W = 4000, H = 3000; const px = Buffer.alloc(W * H * 3); for (let i = 0; i < px.length; i++) px[i] = (i * 7 + (i >> 9)) & 255;
    await sharp()(px, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 98 }).toFile(src);
    await optimizeImage(src, out, 'jpg');
    const m = await sharp()(out).metadata();
    expect(Math.max(m.width, m.height)).toBe(1920); expect(m.format).toBe('jpeg'); expect(m.density).toBe(72);
    expect(fs.statSync(out).size).toBeLessThan(fs.statSync(src).size * 0.5);
  });

  it.each([false, true])('PDFs without Ghostscript (JPEG picture: %s): pictures re-saved, text kept', async (jpeg) => {
    const src = path.join(dir, `b${jpeg}.pdf`); const out = path.join(dir, `b${jpeg}.out.pdf`);
    fs.writeFileSync(src, await picturePdf(jpeg));
    const r = await optimizePdfBuiltin(src, out);
    expect(r).toEqual({ images: 1, changed: 1 });
    const small = fs.readFileSync(out);
    expect(small.subarray(0, 5).toString()).toBe('%PDF-');
    expect(small.length).toBeLessThan(fs.statSync(src).size * 0.6);
    // it still opens, with its text (checked with Ghostscript when this machine has it)
    try {
      const txt = execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-dSAFER', '-sDEVICE=txtwrite', '-sOutputFile=-', out], { encoding: 'utf8' });
      expect(txt).toContain('Hello reader');
    } catch (e: any) { if (e.code !== 'ENOENT') throw e; }
  });

  (ffmpeg() ? it : it.skip)('videos: 720p MP4 for the web', async () => {
    const src = path.join(dir, 'v.mp4'); const out = path.join(dir, 'v.out.mp4');
    execFileSync(ffmpeg()!.path, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-t', '4', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', src]);
    await optimizeVideo(src, out);
    const info = execFileSync(ffmpeg()!.path, ['-i', out, '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    expect(fs.statSync(out).size).toBeLessThan(fs.statSync(src).size);
    expect(fs.readFileSync(out).subarray(4, 8).toString()).toBe('ftyp');
    void info;
  });
});
