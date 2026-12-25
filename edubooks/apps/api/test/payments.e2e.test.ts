/* Story shop and payments: stories by level for children and parents, "ask my school", bank transfer with a proof,
   a card gateway (mocked), and the "online payment is not available yet" message while the publisher has it off. */
import { INestApplication } from '@nestjs/common';
import { createApp, login, ownerPool } from './helpers';

let app: INestApplication;
const pool = ownerPool();
const made: string[] = [];
let realFetch: typeof fetch;
beforeAll(async () => { app = await createApp(); realFetch = global.fetch; await pool.query(`DELETE FROM payment_settings`); });
afterAll(async () => {
  global.fetch = realFetch;
  await pool.query(`DELETE FROM payment_settings`);
  if (made.length) await pool.query(`DELETE FROM stories WHERE id = ANY($1::uuid[])`, [made]);
  await pool.end(); await app?.close();
});

async function upload(agent: any, name: string, buf: Buffer) {
  const st = (await agent.post('/api/uploads').send({ name, size: buf.length, key: `${name}|${buf.length}|${Math.random()}` }).expect(201)).body;
  await agent.put(`/api/uploads/${st.id}/0`).set('Content-Type', 'application/octet-stream').send(buf).expect(200);
  return st.id as string;
}
const mp4 = (n: number) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(300 + n, n)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
const NOT_AVAILABLE = 'Online payment is not available yet. Please contact your school, your teacher or the school admin.';

describe('Story shop and payments', () => {
  it('lets children ask the school and parents pay by bank transfer or card, only when turned on', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const student = await login(app, 'student1', 'Student@123', 'SUN01');
    const { rows: [kid] } = await pool.query(`SELECT u.id FROM users u JOIN schools s ON s.id = u.school_id WHERE u.username = 'student1' AND s.code = 'SUN01'`);
    const uname = `shopparent${Date.now() % 1000000}`;
    await principal.post(`/api/school/students/${kid.id}/parents`).send({ displayName: 'Shop Parent', username: uname, password: 'Parent@12345', relation: 'Mother' }).expect(201);
    const parent = await login(app, uname, 'Parent@12345', 'SUN01');

    // three published stories in the shop (not given to any school): two with a price, one "ask the school" only
    const story = async (title: string, level: string, price: number | null, n: number) => {
      const s = (await admin.post('/api/publishing/stories').send({ title, level, emoji: '🐪' }).expect(201)).body; made.push(s.id);
      await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, `${n}.mp4`, mp4(n)), main: true }).expect(201);
      return (await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: true, inShop: true, price }).expect(200)).body;
    };
    const camel = await story('Shop Camel Ride', 'Level 2', 15.5, 11);
    const duck = await story('Shop Duck Pond', 'Level 1', null, 12);
    const horse = await story('Shop Horse Race', 'Level 2', 20, 13);
    expect([camel.inShop, camel.priceCents, duck.priceCents]).toEqual([true, 1550, null]);

    // 1. nothing turned on: the parent sees the stories by level and the "not available" message
    let shop = (await parent.get(`/api/shop/stories?studentId=${kid.id}`).expect(200)).body;
    expect(shop.pay).toMatchObject({ online: false, message: NOT_AVAILABLE, methods: [], schoolOn: true });
    const lvl = (name: string) => shop.levels.find((l: any) => l.level === name)?.stories.map((s: any) => s.title).filter((t: string) => t.startsWith('Shop '));
    expect(lvl('Level 1')).toEqual(['Shop Duck Pond']);
    expect(lvl('Level 2')).toEqual(['Shop Camel Ride', 'Shop Horse Race']);
    expect(shop.children.map((c: any) => c.id)).toContain(kid.id);
    await parent.post('/api/shop/purchases').send({ studentId: kid.id, storyId: camel.id, method: 'BANK' }).expect(400);
    await student.post('/api/shop/purchases').send({ studentId: kid.id, storyId: camel.id, method: 'BANK' }).expect(403); // children don't pay
    expect((await student.get(`/api/stories/${duck.id}`)).status).toBe(404);

    // 2. the child asks the school; the school admin gives it (and the publisher bills the school)
    await student.post('/api/shop/requests').send({ storyId: duck.id, note: 'Please!' }).expect(200);
    const reqs = (await principal.get('/api/school/story-requests').expect(200)).body;
    const r = reqs.find((x: any) => x.storyId === duck.id);
    expect(r).toMatchObject({ status: 'PENDING', note: 'Please!', byParent: false });
    await principal.post(`/api/school/story-requests/${r.id}/decide`).send({ approve: true, reply: 'Enjoy' }).expect(200);
    await principal.post(`/api/school/story-requests/${r.id}/decide`).send({ approve: true }).expect(400);
    expect((await student.get('/api/student/stories').expect(200)).body.map((s: any) => s.id)).toContain(duck.id);
    await student.get(`/api/stories/${duck.id}`).expect(200);
    let pays = (await admin.get('/api/publishing/payments?status=TODO').expect(200)).body;
    expect(pays.items.find((p: any) => p.storyId === duck.id)).toMatchObject({ method: 'SCHOOL', status: 'BILL_SCHOOL', schoolName: expect.any(String) });

    // 3. the publisher turns on bank transfer (the IBAN is checked)
    await admin.put('/api/publishing/payment-settings').send({ enabled: true, bankOn: true, bank: { accountName: 'Knowledge Gate FZ LLC', iban: 'AE07 0331 2345 6789 0123' } }).expect(400);
    let set = (await admin.put('/api/publishing/payment-settings').send({ enabled: true, bankOn: true,
      bank: { accountName: 'Knowledge Gate FZ LLC', bankName: 'Emirates NBD', iban: 'AE07 0331 2345 6789 0123 456', swift: 'EBILAEAD' } }).expect(200)).body;
    expect(set.ready).toEqual(['BANK']);
    await principal.get('/api/publishing/payment-settings').expect(403);
    shop = (await parent.get(`/api/shop/stories?studentId=${kid.id}`).expect(200)).body;
    expect(shop.pay).toMatchObject({ online: true, message: null, methods: [{ id: 'BANK', label: 'Bank transfer' }] });

    // 4. the parent pays by bank transfer: the account details and a reference, then the proof
    let p = (await parent.post('/api/shop/purchases').send({ studentId: kid.id, storyId: camel.id, method: 'BANK' }).expect(200)).body;
    expect(p).toMatchObject({ status: 'PENDING', amount: 'AED 15.50', method: 'BANK', bank: { iban: 'AE070331234567890123456', accountName: 'Knowledge Gate FZ LLC' } });
    expect(p.reference).toMatch(/^KG-[A-Z2-9]{6}$/);
    const again = (await parent.post('/api/shop/purchases').send({ studentId: kid.id, storyId: camel.id, method: 'BANK' }).expect(200)).body;
    expect(again.id).toBe(p.id); // the same open payment, not a second one
    await parent.post(`/api/shop/purchases/${p.id}/proof`).attach('file', Buffer.from('not a receipt'), 'receipt.txt').expect(400);
    p = (await parent.post(`/api/shop/purchases/${p.id}/proof`).field('note', 'Paid from ADCB').attach('file', png, 'receipt.png').expect(200)).body;
    expect(p).toMatchObject({ status: 'PROOF_SENT', hasProof: true, payerNote: 'Paid from ADCB' });
    expect((await student.get(`/api/stories/${camel.id}`)).status).toBe(404); // not until the publisher approves
    pays = (await admin.get('/api/publishing/payments?status=TODO').expect(200)).body;
    expect(pays.items[0]).toMatchObject({ id: p.id, status: 'PROOF_SENT' });
    expect(pays.totals.proofs).toBeGreaterThanOrEqual(1);
    const f = await admin.get(`/api/shop/purchases/${p.id}/proof`).expect(200);
    expect(f.headers['content-type']).toBe('image/png');
    await principal.get(`/api/shop/purchases/${p.id}/proof`).expect(403);
    const { rows: [n] } = await pool.query(`SELECT count(*)::int AS n FROM notifications WHERE kind = 'payment_proof' AND title LIKE $1`, [`%${p.reference}`]);
    expect(n.n).toBeGreaterThanOrEqual(1);
    p = (await admin.post(`/api/publishing/payments/${p.id}/approve`).send({ note: 'Arrived' }).expect(200)).body;
    expect(p.status).toBe('PAID');
    await student.get(`/api/stories/${camel.id}`).expect(200);
    shop = (await parent.get(`/api/shop/stories?studentId=${kid.id}`).expect(200)).body;
    expect(shop.levels.flatMap((l: any) => l.stories).find((s: any) => s.id === camel.id).owned).toBe(true);
    await parent.post('/api/shop/purchases').send({ studentId: kid.id, storyId: camel.id, method: 'BANK' }).expect(400); // already has it

    // 5. a transfer that never arrived is rejected
    let q = (await parent.post('/api/shop/purchases').send({ studentId: kid.id, storyId: horse.id, method: 'BANK' }).expect(200)).body;
    q = (await admin.post(`/api/publishing/payments/${q.id}/reject`).send({ note: 'Nothing arrived' }).expect(200)).body;
    expect(q).toMatchObject({ status: 'REJECTED', reviewNote: 'Nothing arrived' });

    // 6. a card gateway (N-Genius, mocked): the key is sealed and only its last 4 characters are shown
    const calls: string[] = [];
    global.fetch = (async (url: any, init: any) => {
      const u = String(url); calls.push(`${init?.method ?? 'GET'} ${u}`);
      const json = (b: any) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (u.endsWith('/identity/auth/access-token')) return json({ access_token: 'tok' });
      if (u.endsWith('/orders') && init?.method === 'POST') return json({ reference: 'ord-77', _links: { payment: { href: 'https://paypage.sandbox.ngenius-payments.com/?code=abc' } } });
      if (u.includes('/orders/ord-77')) return json({ _embedded: { payment: [{ state: 'PURCHASED' }] } });
      return realFetch(url, init);
    }) as any;
    set = (await admin.put('/api/publishing/payment-settings').send({ cardOn: true, cardProvider: 'NGENIUS', cardConfig: { outletRef: 'outlet-1', sandbox: true }, cardSecret: 'secret-api-key-WXYZ' }).expect(200)).body;
    expect(set).toMatchObject({ ready: ['BANK', 'CARD'], hasSecret: true, secretHint: '••••WXYZ', cardConfig: { outletRef: 'outlet-1', sandbox: true } });
    expect(JSON.stringify(set)).not.toContain('secret-api-key');
    const { rows: [raw] } = await pool.query(`SELECT card_secret FROM payment_settings`);
    expect(raw.card_secret).toMatch(/^v1:/);
    await admin.post('/api/publishing/payment-settings/test').expect(200);
    let c = (await parent.post('/api/shop/purchases').set('Origin', 'https://lms.example.ae').send({ studentId: kid.id, storyId: horse.id, method: 'CARD' }).expect(200)).body;
    expect(c).toMatchObject({ status: 'PENDING', method: 'CARD', provider: 'NGENIUS', checkoutUrl: 'https://paypage.sandbox.ngenius-payments.com/?code=abc', amount: 'AED 20.00' });
    expect(calls.some((x) => x.startsWith('POST https://api-gateway.sandbox.ngenius-payments.com/transactions/outlets/outlet-1/orders'))).toBe(true);
    c = (await parent.post(`/api/shop/purchases/${c.id}/check`).expect(200)).body;
    expect(c.status).toBe('PAID');
    await student.get(`/api/stories/${horse.id}`).expect(200);
    const mine = (await parent.get('/api/shop/purchases').expect(200)).body;
    expect(mine.map((x: any) => x.status)).toEqual(expect.arrayContaining(['PAID', 'REJECTED']));
    global.fetch = realFetch;

    // 7. turned off again: back to the message
    await admin.put('/api/publishing/payment-settings').send({ enabled: false }).expect(200);
    shop = (await student.get('/api/shop/stories').expect(200)).body;
    expect(shop.pay).toMatchObject({ online: false, message: NOT_AVAILABLE });
    expect(shop.children).toEqual([]);
  });
});
