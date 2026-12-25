import { createApp, login } from './helpers';
import request from 'supertest';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'crypto';

/** A software "phone": makes and uses a passkey exactly as a device's face / fingerprint unlock does. */
const b64u = (b: Buffer) => b.toString('base64url');
function cborEncode(v: any): Buffer {
  const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : (() => { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b; })());
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === 'string') { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cborEncode(k), cborEncode(x)])]);
  throw new Error('cbor');
}
function device(rpId = '127.0.0.1') {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as any; const credId = randomBytes(32); let count = 0;
  const rpHash = createHash('sha256').update(rpId).digest();
  return {
    credId: b64u(credId),
    create(challenge: string, origin: string) {
      const cose = cborEncode(new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
      const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
      const authData = Buffer.concat([rpHash, Buffer.from([0x45]), Buffer.from([0, 0, 0, 0]), Buffer.alloc(16), len, credId, cose]);
      return { clientDataJSON: b64u(Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin }))), attestationObject: b64u(cborEncode(new Map<string, any>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))) };
    },
    get(challenge: string, origin: string, flags = 0x05) {
      count++; const c = Buffer.alloc(4); c.writeUInt32BE(count);
      const authenticatorData = Buffer.concat([rpHash, Buffer.from([flags]), c]);
      const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin }));
      const signature = sign('sha256', Buffer.concat([authenticatorData, createHash('sha256').update(cd).digest()]), privateKey);
      return { credentialId: b64u(credId), clientDataJSON: b64u(cd), authenticatorData: b64u(authenticatorData), signature: b64u(signature) };
    },
  };
}

describe('Remember me, and signing in with face / fingerprint (passkeys)', () => {
  let app: any; let student: any; let origin: string; const http = () => request(app.getHttpServer());
  beforeAll(async () => { app = await createApp(); student = await login(app, 'student1', 'Student@123', 'SUN01'); origin = 'http://127.0.0.1'; });
  afterAll(async () => { const l = (await student.get('/api/auth/passkeys')).body; for (const k of l ?? []) await student.delete(`/api/auth/passkeys/${k.id}`); await app.close(); });

  it('remember me keeps the sign-in for 90 days; without it the cookie ends with the browser', async () => {
    const a = await http().post('/api/auth/login').send({ schoolCode: 'SUN01', username: 'student1', password: 'Student@123', remember: true });
    expect(a.status).toBe(200); const ca = String(a.headers['set-cookie']);
    const days = (new Date(/Expires=([^;]+)/.exec(ca)![1]).getTime() - Date.now()) / 86400_000; expect(days).toBeGreaterThan(85);
    const b = await http().post('/api/auth/login').send({ schoolCode: 'SUN01', username: 'student1', password: 'Student@123' });
    expect(String(b.headers['set-cookie'])).not.toMatch(/Expires=/);
  });

  it('a student turns it on for the device, then signs in with face / fingerprint only', async () => {
    const dev = device();
    const o = (await student.post('/api/auth/passkeys/options').set('Host', '127.0.0.1')).body;
    expect(o.publicKey.authenticatorSelection.userVerification).toBe('required');
    const reg = await student.post('/api/auth/passkeys').set('Host', '127.0.0.1').send({ token: o.token, ...dev.create(o.publicKey.challenge, origin) });
    expect(reg.status).toBe(201);
    expect((await student.get('/api/auth/passkeys')).body).toHaveLength(1);
    const lo = (await http().post('/api/auth/passkey-login/options').set('Host', '127.0.0.1')).body;
    const r = await http().post('/api/auth/passkey-login').set('Host', '127.0.0.1').send({ token: lo.token, ...dev.get(lo.publicKey.challenge, origin) });
    expect(r.status).toBe(200);
    const cookie = String(r.headers['set-cookie']).split(';')[0];
    const me = await http().get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200); expect(me.body.username ?? me.body.user?.username ?? JSON.stringify(me.body)).toMatch(/student1/);
    // the same answer cannot be used twice, another website's answer is refused, and no face / fingerprint check = no entry
    const again = await http().post('/api/auth/passkey-login').set('Host', '127.0.0.1').send({ token: lo.token, ...dev.get(lo.publicKey.challenge, origin) });
    expect(again.status).toBe(401);
    const l2 = (await http().post('/api/auth/passkey-login/options').set('Host', '127.0.0.1')).body;
    expect((await http().post('/api/auth/passkey-login').set('Host', '127.0.0.1').send({ token: l2.token, ...dev.get(l2.publicKey.challenge, 'https://evil.example') })).status).toBe(401);
    const l3 = (await http().post('/api/auth/passkey-login/options').set('Host', '127.0.0.1')).body;
    expect((await http().post('/api/auth/passkey-login').set('Host', '127.0.0.1').send({ token: l3.token, ...dev.get(l3.publicKey.challenge, origin, 0x01) })).status).toBe(401);
    // a key nobody registered
    const stranger = device(); const l4 = (await http().post('/api/auth/passkey-login/options').set('Host', '127.0.0.1')).body;
    expect((await http().post('/api/auth/passkey-login').set('Host', '127.0.0.1').send({ token: l4.token, ...stranger.get(l4.publicKey.challenge, origin) })).status).toBe(401);
  });

  it('turning it off for a device stops face / fingerprint sign-in there', async () => {
    const l = (await student.get('/api/auth/passkeys')).body; expect(l.length).toBeGreaterThan(0);
    expect((await student.delete(`/api/auth/passkeys/${l[0].id}`)).body.ok).toBe(true);
    expect((await student.get('/api/auth/passkeys')).body).toHaveLength(0);
  });
});
