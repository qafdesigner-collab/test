/* Parents buy books online for their child: the publisher chooses the books and prices, the parent pays (bank transfer
   with a proof, or a card), and once paid the child gets the book for the school year as a one-seat licence. */
import { INestApplication } from '@nestjs/common';
import { createApp, login, ownerPool } from './helpers';

let app: INestApplication;
const pool = ownerPool();
let realFetch: typeof fetch;
let productIds: string[] = [];
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
const NOT_AVAILABLE = 'Online payment is not available yet. Please contact your school, your teacher or the school admin.';

beforeAll(async () => { app = await createApp(); realFetch = global.fetch; await pool.query(`DELETE FROM payment_settings`); });
afterAll(async () => {
  global.fetch = realFetch;
  await pool.query(`DELETE FROM payment_settings`);
  if (productIds.length) await pool.query(`UPDATE products SET parent_on = false, archived = true WHERE id = ANY($1::uuid[])`, [productIds]);
  // take the bought seats back, so other tests find the child as before
  const pools = `SELECT pool_id FROM story_purchases WHERE product_id = ANY($1::uuid[]) AND pool_id IS NOT NULL`;
  if (productIds.length) {
    await pool.query(`UPDATE access_entitlements SET active = false WHERE assignment_id IN (SELECT id FROM license_assignments WHERE pool_id IN (${pools}))`, [productIds]);
    await pool.query(`UPDATE license_assignments SET status = 'REVOKED' WHERE pool_id IN (${pools})`, [productIds]);
    await pool.query(`UPDATE license_pools SET status = 'REVOKED' WHERE id IN (${pools})`, [productIds]);
  }
  await pool.end(); await app?.close();
});

describe('Parents buy books online', () => {
  it('sells the chosen books, takes the payment, then gives the book to the child', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const sales = await login(app, 'sales', 'Admin@12345');
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const student = await login(app, 'student3', 'Student@123', 'SUN01');
    const { rows: [kid] } = await pool.query(`SELECT u.id FROM users u JOIN schools s ON s.id = u.school_id WHERE u.username = 'student3' AND s.code = 'SUN01'`);
    const uname = `bookparent${Date.now() % 1000000}`;
    await principal.post(`/api/school/students/${kid.id}/parents`).send({ displayName: 'Book Parent', username: uname, password: 'Parent@12345', relation: 'Father' }).expect(201);
    const parent = await login(app, uname, 'Parent@12345', 'SUN01');

    // two products, each a book the child does not have yet
    const { rows: eds } = await pool.query(`SELECT be.id, be.publisher_id FROM book_editions be JOIN users u ON u.id = $1 AND u.publisher_id = be.publisher_id
      WHERE NOT EXISTS (SELECT 1 FROM access_entitlements e WHERE e.edition_id = be.id AND e.user_id = $1 AND e.active) ORDER BY be.created_at LIMIT 2`, [kid.id]);
    expect(eds.length).toBe(2);
    const free: { id: string; name: string }[] = [];
    for (const [i, e] of eds.entries()) {
      const name = `Parent Book ${i + 1} ${Date.now() % 100000}`;
      const { rows: [pr] } = await pool.query(`INSERT INTO products (publisher_id, sku, name, kind) VALUES ($1, $2, $3, 'BUNDLE') RETURNING id`, [e.publisher_id, `PB-${Date.now()}-${i}`, name]);
      const { rows: [v] } = await pool.query(`INSERT INTO product_versions (publisher_id, product_id, version_no, status, price_minor, currency) VALUES ($1, $2, 1, 'ACTIVE', 1000, 'AED') RETURNING id`, [e.publisher_id, pr.id]);
      await pool.query(`INSERT INTO bundle_items (product_version_id, edition_id, publisher_id) VALUES ($1, $2, $3)`, [v.id, e.id, e.publisher_id]);
      free.push({ id: pr.id, name });
    }
    const [bookA, bookB] = free; productIds = free.map((f) => f.id);

    // 1. the publisher chooses what parents can buy; a price is needed; sales can look but not change
    const list = (await admin.get('/api/publishing/parent-books').expect(200)).body;
    expect(list.books.map((b: any) => b.id)).toEqual(expect.arrayContaining(productIds));
    await admin.put(`/api/publishing/parent-books/${bookA.id}`).send({ on: true }).expect(400); // no price yet
    await sales.get('/api/publishing/parent-books').expect(200);
    await sales.put(`/api/publishing/parent-books/${bookA.id}`).send({ on: true, priceCents: 100 }).expect(403);
    await admin.put(`/api/publishing/parent-books/${bookA.id}`).send({ on: true, priceCents: 4500 }).expect(200);
    await admin.put(`/api/publishing/parent-books/${bookB.id}`).send({ on: true, priceCents: 3000 }).expect(200);

    // 2. payments off: the parent sees the books and the message, and cannot pay; children and school admins cannot use the parent shop
    let shop = (await parent.get(`/api/shop/books?studentId=${kid.id}`).expect(200)).body;
    expect(shop.pay).toMatchObject({ online: false, message: NOT_AVAILABLE });
    expect(shop.year).toBeTruthy();
    const a = shop.books.find((b: any) => b.id === bookA.id);
    expect(a).toMatchObject({ name: bookA.name, priceCents: 4500, owned: false, openPurchase: null });
    await parent.post('/api/shop/book-purchases').send({ studentId: kid.id, productId: bookA.id, method: 'BANK' }).expect(400);
    await student.get('/api/shop/books').expect(403);
    await principal.get('/api/shop/books').expect(403);

    // 3. bank transfer: reference and account details, proof, then the publisher approves and the child has the book
    await admin.put('/api/publishing/payment-settings').send({ enabled: true, bankOn: true,
      bank: { accountName: 'Knowledge Gate FZ LLC', bankName: 'Emirates NBD', iban: 'AE07 0331 2345 6789 0123 456' } }).expect(200);
    let p = (await parent.post('/api/shop/book-purchases').send({ studentId: kid.id, productId: bookA.id, method: 'BANK' }).expect(200)).body;
    expect(p).toMatchObject({ kind: 'BOOK', productId: bookA.id, status: 'PENDING', amount: 'AED 45.00', bank: { iban: 'AE070331234567890123456' } });
    expect(p.reference).toMatch(/^KG-[A-Z2-9]{6}$/);
    expect((await parent.post('/api/shop/book-purchases').send({ studentId: kid.id, productId: bookA.id, method: 'BANK' }).expect(200)).body.id).toBe(p.id); // same open payment
    p = (await parent.post(`/api/shop/purchases/${p.id}/proof`).attach('file', png, 'receipt.png').expect(200)).body;
    expect(p.status).toBe('PROOF_SENT');
    const before = (await student.get('/api/library').expect(200)).body.length;
    p = (await admin.post(`/api/publishing/payments/${p.id}/approve`).send({}).expect(200)).body;
    expect(p).toMatchObject({ status: 'PAID', bookGiven: true });
    const lib = (await student.get('/api/library').expect(200)).body;
    expect(lib.length).toBeGreaterThan(before);
    shop = (await parent.get(`/api/shop/books?studentId=${kid.id}`).expect(200)).body;
    expect(shop.books.find((b: any) => b.id === bookA.id).owned).toBe(true);
    await parent.post('/api/shop/book-purchases').send({ studentId: kid.id, productId: bookA.id, method: 'BANK' }).expect(400); // already has it
    // the seat is a one-seat licence of the school for this school year, marked as bought by a parent
    const { rows: [lic] } = await pool.query(`SELECT a.kind, a.quantity, pl.status, (SELECT count(*) FROM license_assignments x WHERE x.pool_id = pl.id AND x.user_id = $2)::int AS held
      FROM story_purchases sp JOIN license_pools pl ON pl.id = sp.pool_id JOIN license_adjustments a ON a.id = pl.adjustment_id WHERE sp.id = $1`, [p.id, kid.id]);
    expect(lic).toEqual({ kind: 'PARENT_PURCHASE', quantity: 1, status: 'ACTIVE', held: 1 });
    // the school cannot take a bought book back or move it, and it is not one of the school's licences to hand out
    const { rows: [asg] } = await pool.query(`SELECT a.id FROM story_purchases sp JOIN license_assignments a ON a.pool_id = sp.pool_id WHERE sp.id = $1`, [p.id]);
    const rel = await principal.post(`/api/school/assignments/${asg.id}/release`).send({ reason: 'test' });
    expect(rel.status).toBe(403);
    const { rows: [still] } = await pool.query(`SELECT status FROM license_assignments WHERE id = $1`, [asg.id]);
    expect(still.status).toBe('ACTIVE');
    // approving again changes nothing
    await admin.post(`/api/publishing/payments/${p.id}/approve`).send({}).expect(400);

    // 4. card (N-Genius, mocked): paid on the gateway page, checked when the parent comes back
    global.fetch = (async (url: any, init: any) => {
      const u = String(url);
      const json = (b: any) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (u.endsWith('/identity/auth/access-token')) return json({ access_token: 'tok' });
      if (u.endsWith('/orders') && init?.method === 'POST') return json({ reference: 'ord-88', _links: { payment: { href: 'https://paypage.sandbox.ngenius-payments.com/?code=book' } } });
      if (u.includes('/orders/ord-88')) return json({ _embedded: { payment: [{ state: 'PURCHASED' }] } });
      return realFetch(url, init);
    }) as any;
    await admin.put('/api/publishing/payment-settings').send({ cardOn: true, cardProvider: 'NGENIUS', cardConfig: { outletRef: 'outlet-1', sandbox: true }, cardSecret: 'secret-api-key-BOOK' }).expect(200);
    let c = (await parent.post('/api/shop/book-purchases').set('Origin', 'https://lms.example.ae').send({ studentId: kid.id, productId: bookB.id, method: 'CARD' }).expect(200)).body;
    expect(c).toMatchObject({ status: 'PENDING', method: 'CARD', checkoutUrl: 'https://paypage.sandbox.ngenius-payments.com/?code=book', amount: 'AED 30.00' });
    c = (await parent.post(`/api/shop/purchases/${c.id}/check`).expect(200)).body; // runs in the parent's own session
    expect(c).toMatchObject({ status: 'PAID', bookGiven: true });
    shop = (await parent.get(`/api/shop/books?studentId=${kid.id}`).expect(200)).body;
    expect(shop.books.find((b: any) => b.id === bookB.id).owned).toBe(true);
    global.fetch = realFetch;

    // 5. the publisher sees both payments; taken off sale, the book is no longer offered
    const pays = (await admin.get('/api/publishing/payments').expect(200)).body.items.filter((x: any) => x.kind === 'BOOK' && productIds.includes(x.productId));
    expect(pays.map((x: any) => x.status).sort()).toEqual(['PAID', 'PAID']);
    await admin.put(`/api/publishing/parent-books/${bookB.id}`).send({ on: false }).expect(200);
    shop = (await parent.get(`/api/shop/books?studentId=${kid.id}`).expect(200)).body;
    expect(shop.books.some((b: any) => b.id === bookB.id)).toBe(false);
  });
});
