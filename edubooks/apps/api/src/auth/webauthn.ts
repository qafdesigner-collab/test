/**
 * Face / fingerprint sign-in with passkeys (the browser's WebAuthn), checked here with Node's own cryptography so no
 * extra library is needed. The face or fingerprint never leaves the device: the device signs a one-time challenge
 * with a private key that only it holds; the server keeps the matching public key and checks the signature.
 */
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from 'crypto';
import { config } from '../config';

export const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
export const fromB64u = (s: string) => Buffer.from(String(s ?? ''), 'base64url');
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();

// ---- a small CBOR reader (what attestation objects and COSE keys use)
function cbor(buf: Buffer) {
  let i = 0;
  const len = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return buf[i++];
    if (info === 25) { const v = buf.readUInt16BE(i); i += 2; return v; }
    if (info === 26) { const v = buf.readUInt32BE(i); i += 4; return v; }
    if (info === 27) { const v = Number(buf.readBigUInt64BE(i)); i += 8; return v; }
    throw new Error('CBOR: unsupported length');
  };
  const item = (depth = 0): any => {
    if (depth > 16 || i >= buf.length) throw new Error('CBOR: bad data');
    const b = buf[i++]; const major = b >> 5; const info = b & 31;
    switch (major) {
      case 0: return len(info);
      case 1: return -1 - len(info);
      case 2: { const n = len(info); const v = buf.subarray(i, i + n); i += n; return v; }
      case 3: { const n = len(info); const v = buf.subarray(i, i + n).toString('utf8'); i += n; return v; }
      case 4: { const n = len(info); const a = []; for (let k = 0; k < n; k++) a.push(item(depth + 1)); return a; }
      case 5: { const n = len(info); const m = new Map<any, any>(); for (let k = 0; k < n; k++) { const key = item(depth + 1); m.set(key, item(depth + 1)); } return m; }
      case 7: return info === 20 ? false : info === 21 ? true : null;
      default: throw new Error('CBOR: unsupported type');
    }
  };
  const value = item();
  return { value, end: i };
}

/** The relying party is this website: its host name, and the full origin the browser reports. */
export function siteOf(req: any) {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
  const name = host.replace(/:\d+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] ?? (req.secure ? 'https' : 'http')).split(',')[0].trim();
  return { rpId: name, origins: [`${proto}://${host}`, `https://${host}`, `https://${name}`] };
}

// ---- one-time challenges, signed so any app process can check them (several may run behind the web server)
const used = new Map<string, number>();
export function makeChallenge(purpose: 'register' | 'login', userId = '') {
  const c = b64u(randomBytes(32)); const exp = Date.now() + 5 * 60_000;
  const body = b64u(Buffer.from(JSON.stringify({ c, exp, p: purpose, u: userId })));
  const mac = createHmac('sha256', config.fileUrlSecret).update(`passkey:${body}`).digest('base64url');
  return { challenge: c, token: `${body}.${mac}` };
}
export function readChallenge(token: string, purpose: 'register' | 'login', userId = '') {
  const [body, mac] = String(token ?? '').split('.');
  const want = createHmac('sha256', config.fileUrlSecret).update(`passkey:${body}`).digest();
  const got = fromB64u(mac ?? '');
  if (!body || got.length !== want.length || !timingSafeEqual(got, want)) throw new Error('The sign-in request is not valid — please try again');
  const o = JSON.parse(fromB64u(body).toString('utf8'));
  if (o.p !== purpose || (userId && o.u !== userId) || o.exp < Date.now()) throw new Error('The sign-in request has expired — please try again');
  for (const [k, t] of used) if (t < Date.now()) used.delete(k);
  if (used.has(o.c)) throw new Error('This sign-in was already used — please try again');
  used.set(o.c, o.exp);
  return o.c as string;
}

function clientData(json: Buffer, type: string, challenge: string, origins: string[]) {
  const d = JSON.parse(json.toString('utf8'));
  if (d.type !== type) throw new Error('Unexpected request type');
  if (d.challenge !== challenge) throw new Error('The sign-in request does not match');
  if (!origins.includes(d.origin)) throw new Error('This face / fingerprint sign-in belongs to another website');
}
function authData(buf: Buffer, rpId: string) {
  if (buf.length < 37) throw new Error('Bad authenticator data');
  if (!sha256(rpId).equals(buf.subarray(0, 32))) throw new Error('This face / fingerprint sign-in belongs to another website');
  const flags = buf[32];
  if (!(flags & 0x01)) throw new Error('The device did not confirm the person was there');
  if (!(flags & 0x04)) throw new Error('The device did not check the face or fingerprint');
  return { flags, count: buf.readUInt32BE(33), rest: buf.subarray(37) };
}

/** The COSE public key (ES256 or RS256) as a PEM public key. */
function coseToPem(m: Map<number, any>) {
  const kty = m.get(1); const alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1) return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(m.get(-2)), y: b64u(m.get(-3)) }, format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString();
  if (kty === 3 && alg === -257) return createPublicKey({ key: { kty: 'RSA', n: b64u(m.get(-1)), e: b64u(m.get(-2)) }, format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString();
  throw new Error('This device uses a kind of key that is not supported');
}

/** Turning it on: checks what the device sent and returns its credential id and public key. */
export function verifyRegistration(r: { clientDataJSON: string; attestationObject: string }, challenge: string, site: { rpId: string; origins: string[] }) {
  clientData(fromB64u(r.clientDataJSON), 'webauthn.create', challenge, site.origins);
  const att = cbor(fromB64u(r.attestationObject)).value as Map<string, any>;
  const ad = authData(Buffer.from(att.get('authData')), site.rpId);
  if (!(ad.flags & 0x40)) throw new Error('The device sent no key');
  const credLen = ad.rest.readUInt16BE(16);
  const credentialId = b64u(ad.rest.subarray(18, 18 + credLen));
  const key = cbor(ad.rest.subarray(18 + credLen)).value as Map<number, any>;
  return { credentialId, publicKey: coseToPem(key), count: ad.count };
}

/** Signing in: checks the device's signature over this sign-in. Returns the new signature counter. */
export function verifyAssertion(r: { clientDataJSON: string; authenticatorData: string; signature: string }, challenge: string, site: { rpId: string; origins: string[] }, publicKey: string, storedCount: number) {
  const cd = fromB64u(r.clientDataJSON); const ad = fromB64u(r.authenticatorData);
  clientData(cd, 'webauthn.get', challenge, site.origins);
  const a = authData(ad, site.rpId);
  const ok = cryptoVerify('sha256', Buffer.concat([ad, sha256(cd)]), publicKey, fromB64u(r.signature));
  if (!ok) throw new Error('The face / fingerprint sign-in could not be checked');
  if (a.count > 0 && storedCount > 0 && a.count <= storedCount) throw new Error('This device key looks copied — turn face / fingerprint sign-in on again');
  return a.count;
}
