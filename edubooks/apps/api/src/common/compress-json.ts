import { NextFunction, Request, Response } from 'express';
import { brotliCompressSync, constants, gzipSync } from 'zlib';

/**
 * Makes the API's JSON answers smaller on the way to the browser (lists of books, students, results…):
 * brotli when the browser accepts it, else gzip. JSON usually shrinks to a fifth, so pages fill in sooner on
 * slow school connections. Only JSON of 1 KB or more; files, PDFs and streams are sent as before.
 */
export function compressJson(req: Request, res: Response, next: NextFunction) {
  const accept = String(req.headers['accept-encoding'] ?? '');
  const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (!enc || req.method === 'HEAD') return next();
  const send = res.send.bind(res);
  res.send = ((body?: any) => {
    const type = String(res.getHeader('Content-Type') ?? '');
    if ((typeof body === 'string' || Buffer.isBuffer(body)) && /json/.test(type) && !res.getHeader('Content-Encoding') && res.statusCode !== 204 && res.statusCode !== 304) {
      const raw = typeof body === 'string' ? Buffer.from(body) : body;
      if (raw.length >= 1024) {
        const out = enc === 'br' ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : gzipSync(raw, { level: 6 });
        res.setHeader('Content-Encoding', enc); res.setHeader('Vary', 'Accept-Encoding'); res.removeHeader('Content-Length');
        return send(out);
      }
    }
    return send(body);
  }) as any;
  next();
}
