import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { sql, SQL } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StoriesService } from '../stories/stories.service';
import { open, seal } from '../common/secret-box';
import { checkPayment, createCheckout, GatewayConf, GatewayError, Provider, PROVIDERS, testGateway } from './gateways';

export type Method = 'BANK' | 'LINK' | 'CARD';
export const METHODS: Method[] = ['BANK', 'LINK', 'CARD'];
export const NOT_AVAILABLE = 'Online payment is not available yet. Please contact your school, your teacher or the school admin.';
const BANK_KEYS = ['accountName', 'bankName', 'iban', 'swift', 'accountNumber', 'branch', 'instructions'] as const;
const LINK_KEYS = ['url', 'label', 'instructions'] as const;
const OPEN = ['PENDING', 'PROOF_SENT'];
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface SettingsInput {
  enabled?: boolean; currency?: string; note?: string; schoolOn?: boolean;
  bankOn?: boolean; bank?: Partial<Record<(typeof BANK_KEYS)[number], string>>;
  linkOn?: boolean; link?: Partial<Record<(typeof LINK_KEYS)[number], string>>;
  cardOn?: boolean; cardProvider?: Provider | null; cardConfig?: Record<string, string | boolean>; cardSecret?: string;
}

/** A small file a payer sends as the proof of a bank transfer: a photo or a PDF of the receipt. */
export const PROOF_MAX = 5 * 1048576;
function proofType(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}
/** IBAN check digits (ISO 13616, mod 97); a UAE IBAN is 23 characters. */
export function ibanOk(iban: string) {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/.test(iban) || (iban.startsWith('AE') && !/^AE[0-9]{21}$/.test(iban))) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let r = 0; for (const ch of digits) r = (r * 10 + Number(ch)) % 97;
  return r === 1;
}
const money = (cents: number, cur: string) => `${cur} ${(cents / 100).toFixed(2)}`;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

@Injectable()
export class PaymentsService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly notes: NotificationsService, private readonly stories: StoriesService) {}
  private get q() { return this.db.q; }
  private get ctx() { return this.db.ctx; }
  private rows<T = any>(s: SQL) { return this.q.execute(s).then((r) => r.rows as T[]); }
  private is(role: string) { return this.ctx.roles.includes(role); }
  private sid() { if (!this.ctx.schoolId) throw new ForbiddenException('This is for school accounts'); return this.ctx.schoolId; }

  // ===================== settings (publisher) =====================
  private async raw() {
    const [s] = await this.rows(sql`SELECT * FROM payment_settings WHERE publisher_id = ${this.ctx.publisherId}`);
    return s ?? null;
  }
  private gateway(s: any): { provider: Provider; conf: GatewayConf } | null {
    if (!s?.card_provider || !s.card_secret) return null;
    return { provider: s.card_provider, conf: { config: s.card_config ?? {}, secret: open(s.card_secret), sandbox: !!s.card_config?.sandbox } };
  }
  /** Which ways to pay are ready to use (turned on and filled in). */
  private ready(s: any): Method[] {
    if (!s?.enabled) return [];
    const out: Method[] = [];
    if (s.bank_on && str(s.bank?.iban, 40) && str(s.bank?.accountName, 120)) out.push('BANK');
    if (s.link_on && /^https:\/\//.test(str(s.link?.url, 500))) out.push('LINK');
    if (s.card_on && this.gateway(s)) out.push('CARD');
    return out;
  }
  async settings() {
    const s = await this.raw();
    const secret = s?.card_secret ? open(s.card_secret) : '';
    return {
      enabled: !!s?.enabled, currency: s?.currency ?? 'AED', note: s?.note ?? '', schoolOn: s ? s.school_on : true,
      bankOn: !!s?.bank_on, bank: Object.fromEntries(BANK_KEYS.map((k) => [k, s?.bank?.[k] ?? ''])),
      linkOn: !!s?.link_on, link: Object.fromEntries(LINK_KEYS.map((k) => [k, s?.link?.[k] ?? ''])),
      cardOn: !!s?.card_on, cardProvider: s?.card_provider ?? null, cardConfig: s?.card_config ?? {},
      hasSecret: !!secret, secretHint: secret ? `••••${secret.slice(-4)}` : '',
      ready: this.ready(s), providers: PROVIDERS, updatedAt: s?.updated_at ?? null,
    };
  }
  async saveSettings(d: SettingsInput) {
    const s = await this.raw();
    const provider: Provider | null = d.cardProvider !== undefined ? d.cardProvider : s?.card_provider ?? null;
    if (provider && !PROVIDERS[provider]) throw new BadRequestException('Unknown payment gateway');
    // only the gateway's own, non-secret fields are kept in the config (the key is sealed apart)
    let cardConfig: Record<string, any> = s?.card_config ?? {};
    if (d.cardConfig !== undefined || d.cardProvider !== undefined) {
      const fields = provider ? PROVIDERS[provider].fields.filter((f) => !f.secret).map((f) => f.key) : [];
      const src: Record<string, any> = d.cardConfig ?? (provider === s?.card_provider ? cardConfig : {});
      cardConfig = { ...Object.fromEntries(fields.map((k) => [k, str(src[k], 200)])), sandbox: !!src.sandbox };
    }
    let secret: string = s?.card_secret ?? '';
    if (d.cardSecret?.trim()) secret = seal(d.cardSecret.trim());
    else if (provider !== (s?.card_provider ?? null)) secret = ''; // a new gateway needs its own key
    const bank = d.bank !== undefined ? Object.fromEntries(BANK_KEYS.map((k) => [k, str(d.bank![k], k === 'instructions' ? 1000 : 120)])) : s?.bank ?? {};
    if (bank.iban) bank.iban = String(bank.iban).replace(/\s+/g, '').toUpperCase();
    const link = d.link !== undefined ? Object.fromEntries(LINK_KEYS.map((k) => [k, str(d.link![k], k === 'instructions' ? 1000 : 500)])) : s?.link ?? {};
    if (link.url && !/^https:\/\//.test(link.url)) throw new BadRequestException('The payment link must start with https://');
    if (bank.iban && !ibanOk(bank.iban)) throw new BadRequestException('That IBAN does not look right (a UAE IBAN is AE + 21 digits)');
    const v = {
      enabled: d.enabled ?? !!s?.enabled, currency: (d.currency ?? s?.currency ?? 'AED').toUpperCase(), note: d.note !== undefined ? str(d.note, 1000) : s?.note ?? '',
      schoolOn: d.schoolOn ?? (s ? s.school_on : true), bankOn: d.bankOn ?? !!s?.bank_on, linkOn: d.linkOn ?? !!s?.link_on, cardOn: d.cardOn ?? !!s?.card_on,
    };
    if (!/^[A-Z]{3}$/.test(v.currency)) throw new BadRequestException('Currency is a 3-letter code, e.g. AED');
    await this.q.execute(sql`INSERT INTO payment_settings (publisher_id, enabled, currency, note, school_on, bank_on, bank, link_on, link, card_on, card_provider, card_config, card_secret, updated_by, updated_at)
      VALUES (${this.ctx.publisherId}, ${v.enabled}, ${v.currency}, ${v.note}, ${v.schoolOn}, ${v.bankOn}, ${JSON.stringify(bank)}::jsonb, ${v.linkOn}, ${JSON.stringify(link)}::jsonb,
        ${v.cardOn}, ${provider}, ${JSON.stringify(cardConfig)}::jsonb, ${secret}, ${this.ctx.userId}, now())
      ON CONFLICT (publisher_id) DO UPDATE SET enabled = EXCLUDED.enabled, currency = EXCLUDED.currency, note = EXCLUDED.note, school_on = EXCLUDED.school_on,
        bank_on = EXCLUDED.bank_on, bank = EXCLUDED.bank, link_on = EXCLUDED.link_on, link = EXCLUDED.link, card_on = EXCLUDED.card_on,
        card_provider = EXCLUDED.card_provider, card_config = EXCLUDED.card_config, card_secret = EXCLUDED.card_secret, updated_by = EXCLUDED.updated_by, updated_at = now()`);
    await this.audit.log('payments.settings', 'publisher', this.ctx.publisherId, `Changed the payment settings (${[v.enabled ? 'online payments on' : 'online payments off', v.bankOn && 'bank transfer', v.linkOn && 'payment link', v.cardOn && provider].filter(Boolean).join(', ')})`);
    return this.settings();
  }
  /** Try the gateway keys (sign in to the gateway) without taking a payment. */
  async testCard() {
    const g = this.gateway(await this.raw());
    if (!g) throw new BadRequestException('Choose a gateway and enter its key first');
    try { await testGateway(g.provider, g.conf); } catch (e: any) { throw new BadRequestException(e instanceof GatewayError ? e.message : String(e?.message ?? e)); }
    return { ok: true, message: `${PROVIDERS[g.provider].label}: the keys work` };
  }

  /** What a parent / student sees about paying. */
  private async payInfo() {
    const s = await this.raw();
    const methods = this.ready(s);
    return {
      currency: s?.currency ?? 'AED', note: s?.note ?? '', schoolOn: s ? !!s.school_on : true,
      methods: methods.map((m) => ({ id: m, label: m === 'BANK' ? 'Bank transfer' : m === 'LINK' ? (str(s.link?.label, 80) || 'Pay by link') : 'Card / Apple Pay / Google Pay' })),
      online: methods.length > 0, message: methods.length ? null : NOT_AVAILABLE,
    };
  }

  // ===================== the shop (students and parents) =====================
  private async children() {
    return this.rows<{ id: string; name: string }>(sql`SELECT k.id, k.display_name AS name FROM parent_students ps JOIN users k ON k.id = ps.student_id
      WHERE ps.parent_id = ${this.ctx.userId} AND k.status = 'ACTIVE' ORDER BY k.display_name`);
  }
  /** The child the shop is for: a student is their own; a parent picks one of their children. */
  private async childOf(studentId?: string) {
    if (this.is('STUDENT') && !this.is('PARENT')) {
      if (studentId && studentId !== this.ctx.userId) throw new ForbiddenException('Not you');
      return this.ctx.userId;
    }
    if (!this.is('PARENT')) throw new ForbiddenException('For students and parents');
    const kids = await this.children();
    if (!kids.length) throw new BadRequestException('No child is linked to your account yet: ask the school');
    if (!studentId) return kids[0].id;
    if (!kids.some((k) => k.id === studentId)) throw new ForbiddenException('Not your child');
    return studentId;
  }
  async shop(studentId?: string) {
    const sid = this.sid(); const kid = await this.childOf(studentId);
    const owned = new Set(await this.stories.studentIds(kid));
    const list = await this.rows(sql`SELECT s.id, s.title, s.summary, s.level, s.language, s.emoji, s.color, s.minutes, s.price_cents AS "priceCents",
        CASE WHEN s.cover_asset_id IS NOT NULL THEN '/api/stories/' || s.id || '/cover?v=' || left(s.cover_asset_id::text, 8) END AS "coverUrl",
        EXISTS (SELECT 1 FROM story_levels l WHERE l.story_id = s.id) AS pack,
        (SELECT r.status FROM story_requests r WHERE r.story_id = s.id AND r.student_id = ${kid} ORDER BY r.created_at DESC LIMIT 1) AS "requestStatus",
        (SELECT json_build_object('id', p.id, 'status', p.status, 'method', p.method, 'reference', p.reference) FROM story_purchases p
          WHERE p.story_id = s.id AND p.student_id = ${kid} AND p.status IN ('PENDING', 'PROOF_SENT') ORDER BY p.created_at DESC LIMIT 1) AS "openPurchase"
      FROM stories s WHERE s.published AND (s.in_shop OR s.id = ANY(${owned.size ? sql`ARRAY[${sql.join([...owned].map((i) => sql`${i}::uuid`), sql`, `)}]` : sql`'{}'::uuid[]`}))
      ORDER BY s.level, s.title LIMIT 2000`);
    const byLevel = new Map<string, any[]>();
    for (const s of list as any[]) {
      s.owned = owned.has(s.id);
      const k = (s.level || '').trim() || 'More stories';
      if (!byLevel.has(k)) byLevel.set(k, []);
      byLevel.get(k)!.push(s);
    }
    const levels = [...byLevel.entries()].sort(([a], [b]) => (a === 'More stories' ? 1 : b === 'More stories' ? -1 : a.localeCompare(b, undefined, { numeric: true })))
      .map(([level, stories]) => ({ level, stories }));
    const [school] = await this.rows(sql`SELECT name FROM schools WHERE id = ${sid}`);
    return { studentId: kid, children: this.is('PARENT') ? await this.children() : [], school: school?.name ?? '', pay: await this.payInfo(), levels };
  }
  private async shopStory(storyId: string) {
    const [s] = await this.rows(sql`SELECT id, title, price_cents AS "priceCents", in_shop AS "inShop", published FROM stories WHERE id = ${storyId}`);
    if (!s || !s.published || !s.inShop) throw new NotFoundException('This story is not in the shop');
    return s;
  }
  private schoolAdmins() {
    return this.rows<{ id: string }>(sql`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role::text = 'SCHOOL_ADMIN' WHERE u.school_id = ${this.sid()} AND u.status = 'ACTIVE'`);
  }
  private staffIds() { return this.rows<{ id: string }>(sql`SELECT id FROM app_staff_user_ids() AS id`); }

  /** "Ask my school": the school admin says yes (the school gives / sells the story) or no. */
  async request(d: { studentId?: string; storyId: string; note?: string }) {
    const sid = this.sid(); const kid = await this.childOf(d.studentId);
    const s = await this.shopStory(d.storyId);
    if ((await this.payInfo()).schoolOn === false) throw new BadRequestException('Asking the school for stories is turned off');
    if ((await this.stories.studentIds(kid)).includes(s.id)) throw new BadRequestException('Already has this story');
    const [r] = await this.rows(sql`INSERT INTO story_requests (publisher_id, school_id, student_id, story_id, requested_by, note)
      VALUES (${this.ctx.publisherId}, ${sid}, ${kid}, ${s.id}, ${this.ctx.userId}, ${str(d.note, 500)})
      ON CONFLICT (student_id, story_id) WHERE status = 'PENDING' DO UPDATE SET note = EXCLUDED.note RETURNING id`);
    const [kidRow] = await this.rows(sql`SELECT display_name AS name FROM users WHERE id = ${kid}`);
    await this.notes.notify(await this.schoolAdmins(), { kind: 'story_request', title: `Story request: ${s.title}`, body: `${kidRow?.name ?? 'A student'} would like this story.`, link: '/school/stories?tab=requests' });
    return { ok: true, id: r.id };
  }

  /** A parent pays for a story for their child. */
  async buy(d: { studentId: string; storyId: string; method: Method; note?: string }, origin: string) {
    if (!this.is('PARENT')) throw new ForbiddenException('Parents can buy stories');
    const sid = this.sid(); const kid = await this.childOf(d.studentId);
    const s = await this.shopStory(d.storyId);
    if (!s.priceCents) throw new BadRequestException('This story is not sold online: ask the school');
    const set = await this.raw();
    if (!this.ready(set).includes(d.method)) throw new BadRequestException(NOT_AVAILABLE);
    if ((await this.stories.studentIds(kid)).includes(s.id)) throw new BadRequestException('Your child already has this story');
    const [open_] = await this.rows(sql`SELECT id FROM story_purchases WHERE story_id = ${s.id} AND student_id = ${kid} AND method = ${d.method} AND status IN ('PENDING', 'PROOF_SENT') LIMIT 1`);
    if (open_ && d.method !== 'CARD') return this.purchase(open_.id);
    if (open_) await this.q.execute(sql`UPDATE story_purchases SET status = 'CANCELLED', updated_at = now() WHERE id = ${open_.id}`); // a fresh card page each time
    const reference = await this.newReference();
    const [p] = await this.rows<{ id: string }>(sql`INSERT INTO story_purchases (publisher_id, school_id, payer_id, student_id, story_id, title, amount_cents, currency, method, provider, reference, payer_note)
      VALUES (${this.ctx.publisherId}, ${sid}, ${this.ctx.userId}, ${kid}, ${s.id}, ${s.title.slice(0, 200)}, ${s.priceCents}, ${set.currency}, ${d.method},
        ${d.method === 'CARD' ? set.card_provider : null}, ${reference}, ${str(d.note, 500)}) RETURNING id`);
    if (d.method === 'CARD') await this.startCard(p.id, set, { reference, amountCents: s.priceCents, title: s.title, back: `${origin}/parent/stories?purchase=${p.id}` });
    await this.audit.log('payments.start', 'story_purchase', p.id, `Started paying ${money(s.priceCents, set.currency)} for “${s.title}” (${d.method}, ${reference})`, undefined, undefined, sid);
    return this.purchase(p.id);
  }
  private async newReference() {
    for (let i = 0; i < 8; i++) {
      const b = randomBytes(6); const ref = `KG-${[...b].map((x) => REF_CHARS[x % REF_CHARS.length]).join('')}`;
      const [x] = await this.rows(sql`SELECT 1 FROM story_purchases WHERE reference = ${ref}`);
      if (!x) return ref;
    }
    throw new Error('Could not make a payment reference');
  }

  private async row(id: string) {
    const [p] = await this.rows(sql`SELECT p.*, u.display_name AS student_name, py.display_name AS payer_name, sc.name AS school_name,
        EXISTS (SELECT 1 FROM payment_proofs f WHERE f.purchase_id = p.id) AS has_proof
      FROM story_purchases p JOIN users u ON u.id = p.student_id LEFT JOIN users py ON py.id = p.payer_id JOIN schools sc ON sc.id = p.school_id WHERE p.id = ${id}`);
    if (!p) throw new NotFoundException('Payment not found');
    return p;
  }
  private view(p: any, set: any, full: boolean) {
    const out: any = {
      id: p.id, reference: p.reference, title: p.title, kind: p.product_id ? 'BOOK' : 'STORY', storyId: p.story_id, productId: p.product_id, bookGiven: !!p.pool_id, studentId: p.student_id, studentName: p.student_name, payerName: p.payer_name, schoolName: p.school_name,
      amountCents: p.amount_cents, currency: p.currency, amount: money(p.amount_cents, p.currency), method: p.method, provider: p.provider, status: p.status,
      payerNote: p.payer_note, reviewNote: p.review_note, hasProof: p.has_proof, paidAt: p.paid_at, createdAt: p.created_at, updatedAt: p.updated_at,
    };
    if (full && OPEN.includes(p.status)) {
      if (p.method === 'BANK') out.bank = Object.fromEntries(BANK_KEYS.map((k) => [k, set?.bank?.[k] ?? '']));
      if (p.method === 'LINK') out.link = Object.fromEntries(LINK_KEYS.map((k) => [k, set?.link?.[k] ?? '']));
      if (p.method === 'CARD' && p.status === 'PENDING') out.checkoutUrl = p.checkout_url;
    }
    return out;
  }
  /** One of my payments (parent), or any payment (publisher staff). */
  async purchase(id: string) {
    const p = await this.row(id);
    this.assertMine(p);
    return this.view(p, await this.raw(), true);
  }
  private assertMine(p: any) {
    if (this.ctx.staff) return;
    if (p.payer_id !== this.ctx.userId) throw new ForbiddenException('Not your payment');
  }
  async myPurchases() {
    const set = await this.raw();
    const list = await this.rows(sql`SELECT p.*, u.display_name AS student_name, NULL AS payer_name, NULL AS school_name,
        EXISTS (SELECT 1 FROM payment_proofs f WHERE f.purchase_id = p.id) AS has_proof
      FROM story_purchases p JOIN users u ON u.id = p.student_id WHERE p.payer_id = ${this.ctx.userId} ORDER BY p.created_at DESC LIMIT 200`);
    return list.map((p) => this.view(p, set, true));
  }
  async cancel(id: string) {
    const p = await this.row(id); this.assertMine(p);
    if (!OPEN.includes(p.status)) throw new BadRequestException('This payment can no longer be cancelled');
    await this.q.execute(sql`UPDATE story_purchases SET status = 'CANCELLED', updated_at = now() WHERE id = ${id}`);
    return this.purchase(id);
  }

  /** The payer sends the proof of the bank transfer (or of paying by link). */
  async proof(id: string, file: { buffer: Buffer; originalname: string } | undefined, note?: string) {
    const p = await this.row(id); this.assertMine(p);
    if (!['BANK', 'LINK'].includes(p.method)) throw new BadRequestException('A proof is for bank transfers and payment links');
    if (!OPEN.includes(p.status)) throw new BadRequestException('This payment is already closed');
    if (!file?.buffer?.length) throw new BadRequestException('Choose the photo or PDF of the transfer receipt');
    if (file.buffer.length > PROOF_MAX) throw new BadRequestException('The file is too big (up to 5 MB)');
    const mime = proofType(file.buffer);
    if (!mime) throw new BadRequestException('Send a photo (JPG, PNG, WebP) or a PDF of the receipt');
    const name = (file.originalname || 'proof').replace(/[\\/\r\n]/g, '_').slice(0, 200);
    await this.q.execute(sql`INSERT INTO payment_proofs (purchase_id, publisher_id, school_id, uploaded_by, name, mime, size, data)
      VALUES (${id}, ${this.ctx.publisherId}, ${p.school_id}, ${this.ctx.userId}, ${name}, ${mime}, ${file.buffer.length}, ${file.buffer})
      ON CONFLICT (purchase_id) DO UPDATE SET name = EXCLUDED.name, mime = EXCLUDED.mime, size = EXCLUDED.size, data = EXCLUDED.data, uploaded_by = EXCLUDED.uploaded_by, created_at = now()`);
    await this.q.execute(sql`UPDATE story_purchases SET status = 'PROOF_SENT', payer_note = CASE WHEN ${str(note, 500)} = '' THEN payer_note ELSE ${str(note, 500)} END, updated_at = now() WHERE id = ${id}`);
    await this.audit.log('payments.proof', 'story_purchase', id, `Sent the transfer proof for ${p.reference}`, undefined, undefined, p.school_id);
    await this.notes.notify(await this.staffIds(), { kind: 'payment_proof', title: `Payment proof: ${p.reference}`, body: `${money(p.amount_cents, p.currency)} for “${p.title}” (${p.student_name}). Check your bank account and approve it.`, link: '/admin/payments' });
    return this.purchase(id);
  }
  async proofFile(id: string) {
    const p = await this.row(id); this.assertMine(p);
    const [f] = await this.rows<{ name: string; mime: string; data: Buffer }>(sql`SELECT name, mime, data FROM payment_proofs WHERE purchase_id = ${id}`);
    if (!f) throw new NotFoundException('No proof was sent');
    return f;
  }

  /** Ask the card gateway whether a card payment went through (after the payer comes back, or by the publisher). */
  async check(id: string) {
    const p = await this.row(id); this.assertMine(p);
    if (p.method !== 'CARD' || !p.provider_ref) return this.purchase(id);
    if (p.status !== 'PENDING' && p.status !== 'FAILED') return this.purchase(id);
    const g = this.gateway(await this.raw());
    if (!g || g.provider !== p.provider) throw new BadRequestException('The card gateway used for this payment is no longer set up');
    let state;
    try { state = await checkPayment(g.provider, g.conf, p.provider_ref); }
    catch (e: any) { throw new BadRequestException(e instanceof GatewayError ? e.message : 'Could not ask the gateway'); }
    if (state === 'PAID') await this.markPaid(p, 'Paid by card');
    else if (state === 'FAILED' && p.status === 'PENDING') await this.q.execute(sql`UPDATE story_purchases SET status = 'FAILED', updated_at = now() WHERE id = ${id}`);
    return this.purchase(id);
  }
  private async markPaid(p: any, note: string) {
    await this.q.execute(sql`UPDATE story_purchases SET status = 'PAID', paid_at = COALESCE(paid_at, now()), reviewed_by = ${this.ctx.staff ? this.ctx.userId : null},
      reviewed_at = ${this.ctx.staff ? sql`now()` : null}, review_note = CASE WHEN ${note} = '' THEN review_note ELSE ${note} END, updated_at = now() WHERE id = ${p.id}`);
    if (p.story_id) await this.q.execute(sql`INSERT INTO story_grants (publisher_id, school_id, student_id, story_id, source, purchase_id, request_id)
      VALUES (${p.publisher_id}, ${p.school_id}, ${p.student_id}, ${p.story_id}, ${p.method === 'SCHOOL' ? 'SCHOOL' : 'PURCHASE'}, ${p.id}, ${p.request_id}) ON CONFLICT (student_id, story_id) DO NOTHING`);
    const book = !!p.product_version_id;
    let given = true;
    if (book) {
      const [g] = await this.rows(sql`SELECT grant_parent_book(${p.id}) AS pool`);
      given = !!g?.pool;
      if (!given) await this.notes.notify(await this.staffIds(), { kind: 'payment_proof', title: `Book not given yet: ${p.reference}`,
        body: `“${p.title}” was paid for ${p.student_name}, but ${p.school_name} has no school year set up. Add the school year, then press Money received again on this payment.`, link: '/admin/payments' });
    }
    await this.audit.log('payments.paid', 'story_purchase', p.id, `Payment ${p.reference} (${money(p.amount_cents, p.currency)}, “${p.title}”) marked paid`, undefined, undefined, p.school_id);
    const link = book ? '/parent/books' : '/parent/stories';
    if (p.payer_id && p.method !== 'SCHOOL') await this.notes.notify([{ id: p.payer_id }], { kind: 'payment_paid', title: `Payment received: ${p.title}`,
      body: book ? (given ? `${p.student_name} can open “${p.title}” now in My books. Reference ${p.reference}.` : `Thank you. The school will give “${p.title}” to ${p.student_name} shortly. Reference ${p.reference}.`)
        : `${p.student_name} can read “${p.title}” now. Reference ${p.reference}.`, link }, { schoolId: p.school_id });
    if (given) await this.notes.notify([{ id: p.student_id }], book ? { kind: 'book_new', title: `New book for you: ${p.title}`, body: 'Find it in My books.', link: '/learn/books' }
      : { kind: 'story_new', title: `New story for you: ${p.title}`, body: 'Find it in your stories.', link: '/learn/stories' }, { schoolId: p.school_id });
  }

  // ===================== books for parents =====================
  /** The books the child can open now (their live book licences). */
  private async kidEditions(kid: string) {
    const rows = await this.rows<{ edition_id: string }>(sql`SELECT DISTINCT e.edition_id FROM access_entitlements e
      JOIN license_assignments a ON a.id = e.assignment_id AND a.status = 'ACTIVE'
      JOIN license_pools p ON p.id = a.pool_id AND p.status = 'ACTIVE' AND p.valid_until > now()
      WHERE e.user_id = ${kid} AND e.active AND e.valid_until > now()`);
    return new Set(rows.map((r) => r.edition_id));
  }
  /** The school year a bought book is given for: the current one, or the next one that has not ended. */
  private async bookYear(schoolId: string) {
    const [y] = await this.rows(sql`SELECT id, name, ends_on AS "endsOn" FROM academic_years WHERE school_id = ${schoolId} AND ends_on > current_date
      ORDER BY (starts_on <= current_date) DESC, starts_on LIMIT 1`);
    return y ?? null;
  }
  /** Books on sale to parents, with the active version (what is bought) and its books. */
  private saleBooks(productId?: string) {
    return this.rows(sql`SELECT pr.id, pr.name, pr.description, pr.parent_price_cents AS "priceCents", pr.grade_id AS "gradeId", g.name AS grade, v.id AS "versionId",
        coalesce((SELECT array_agg(b.edition_id::text) FROM bundle_items b WHERE b.product_version_id = v.id), '{}') AS editions,
        (SELECT bp.id FROM bundle_items b JOIN book_editions be ON be.id = b.edition_id JOIN book_packages bp ON bp.id = be.package_id
          WHERE b.product_version_id = v.id ORDER BY (bp.id = pr.package_id) DESC, bp.title LIMIT 1) AS "packageId"
      FROM products pr JOIN product_versions v ON v.product_id = pr.id AND v.status = 'ACTIVE' LEFT JOIN grades g ON g.id = pr.grade_id
      WHERE pr.parent_on AND NOT pr.archived AND coalesce(pr.parent_price_cents, 0) > 0 ${productId ? sql`AND pr.id = ${productId}` : sql``}
      ORDER BY g.sort NULLS LAST, pr.name LIMIT 1000`);
  }
  async bookShop(studentId?: string) {
    if (!this.is('PARENT')) throw new ForbiddenException('For parents');
    const sid = this.sid(); const kid = await this.childOf(studentId);
    const has = await this.kidEditions(kid);
    const blocked = new Set((await this.rows<{ id: string }>(sql`SELECT package_id AS id FROM school_book_blocks WHERE school_id = ${sid}`)).map((r) => r.id));
    const [cls] = await this.rows(sql`SELECT c.grade_id AS "gradeId" FROM enrolments e JOIN classes c ON c.id = e.class_id WHERE e.student_id = ${kid} AND NOT c.archived AND c.grade_id IS NOT NULL LIMIT 1`);
    const open_ = await this.rows(sql`SELECT DISTINCT ON (product_id) product_id AS "productId", id, status FROM story_purchases
      WHERE student_id = ${kid} AND product_id IS NOT NULL AND status IN ('PENDING', 'PROOF_SENT') ORDER BY product_id, created_at DESC`);
    const list = (await this.saleBooks()).filter((b: any) => !(b.packageId && blocked.has(b.packageId)) && b.editions.length);
    const covers = list.length ? await this.rows(sql`SELECT id, cover_version AS v, cover_color AS color FROM book_packages
      WHERE id = ANY(${`{${list.map((b: any) => b.packageId).filter(Boolean).join(',')}}`}::uuid[])`) : [];
    const books = list.map((b: any) => {
      const c = covers.find((x: any) => x.id === b.packageId);
      return { id: b.id, name: b.name, description: b.description, grade: b.grade, priceCents: b.priceCents, forGrade: !!cls && b.gradeId === cls.gradeId,
        coverUrl: c?.v ? `/api/covers/${c.id}?v=${c.v}` : null, coverColor: c?.color ?? null,
        owned: b.editions.every((e: string) => has.has(e)), openPurchase: open_.find((o: any) => o.productId === b.id) ?? null };
    }).sort((a, b) => Number(b.forGrade) - Number(a.forGrade));
    const [school] = await this.rows(sql`SELECT name FROM schools WHERE id = ${sid}`);
    const year = await this.bookYear(sid);
    return { studentId: kid, children: await this.children(), school: school?.name ?? '', pay: await this.payInfo(), year: year ? { name: year.name, endsOn: year.endsOn } : null, books };
  }

  /** A parent pays for a book for their child. Once paid, the child gets it for the school year. */
  async buyBook(d: { studentId: string; productId: string; method: Method; note?: string }, origin: string) {
    if (!this.is('PARENT')) throw new ForbiddenException('Parents can buy books');
    const sid = this.sid(); const kid = await this.childOf(d.studentId);
    const [b] = await this.saleBooks(d.productId);
    if (!b || !b.editions.length) throw new NotFoundException('This book is not sold online: ask the school');
    const [blocked] = await this.rows(sql`SELECT 1 FROM school_book_blocks WHERE school_id = ${sid} AND package_id = ${b.packageId}`);
    if (blocked) throw new BadRequestException('This book is not available at your child’s school: ask the school');
    if (!(await this.bookYear(sid))) throw new BadRequestException('The school has not set up its school year yet. Please ask the school before paying.');
    const has = await this.kidEditions(kid);
    if (b.editions.every((e: string) => has.has(e))) throw new BadRequestException('Your child already has this book');
    const set = await this.raw();
    if (!this.ready(set).includes(d.method)) throw new BadRequestException(NOT_AVAILABLE);
    const [o] = await this.rows(sql`SELECT id FROM story_purchases WHERE product_id = ${b.id} AND student_id = ${kid} AND method = ${d.method} AND status IN ('PENDING', 'PROOF_SENT') LIMIT 1`);
    if (o && d.method !== 'CARD') return this.purchase(o.id);
    if (o) await this.q.execute(sql`UPDATE story_purchases SET status = 'CANCELLED', updated_at = now() WHERE id = ${o.id}`);
    const reference = await this.newReference(); const title = String(b.name).slice(0, 200);
    const [p] = await this.rows<{ id: string }>(sql`INSERT INTO story_purchases (publisher_id, school_id, payer_id, student_id, product_id, product_version_id, title, amount_cents, currency, method, provider, reference, payer_note)
      VALUES (${this.ctx.publisherId}, ${sid}, ${this.ctx.userId}, ${kid}, ${b.id}, ${b.versionId}, ${title}, ${b.priceCents}, ${set.currency}, ${d.method},
        ${d.method === 'CARD' ? set.card_provider : null}, ${reference}, ${str(d.note, 500)}) RETURNING id`);
    if (d.method === 'CARD') await this.startCard(p.id, set, { reference, amountCents: b.priceCents, title, back: `${origin}/parent/books?purchase=${p.id}` });
    await this.audit.log('payments.start', 'story_purchase', p.id, `Started paying ${money(b.priceCents, set.currency)} for the book “${title}” (${d.method}, ${reference})`, undefined, undefined, sid);
    return this.purchase(p.id);
  }
  private async startCard(id: string, set: any, o: { reference: string; amountCents: number; title: string; back: string }) {
    const g = this.gateway(set)!;
    try {
      const c = await createCheckout(g.provider, g.conf, { reference: o.reference, amountCents: o.amountCents, currency: set.currency, title: o.title, returnUrl: o.back, cancelUrl: `${o.back}&cancelled=1` });
      await this.q.execute(sql`UPDATE story_purchases SET provider_ref = ${c.providerRef}, checkout_url = ${c.url}, updated_at = now() WHERE id = ${id}`);
    } catch (e: any) {
      await this.q.execute(sql`UPDATE story_purchases SET status = 'FAILED', review_note = ${String(e?.message ?? e).slice(0, 500)}, updated_at = now() WHERE id = ${id}`);
      throw new BadRequestException(e instanceof GatewayError ? 'The card payment could not be started. Please try again later, or use another way to pay.' : 'The card payment could not be started');
    }
  }

  // ---------- publisher: which books parents can buy, and for how much ----------
  async parentBooks() {
    const set = await this.raw();
    const rows = await this.rows(sql`SELECT pr.id, pr.name, pr.sku, pr.parent_on AS "on", pr.parent_price_cents AS "priceCents", g.name AS grade,
        (pr.package_id IS NULL) AS bundle, v.price_minor AS "schoolPrice", v.currency AS "schoolCurrency",
        (SELECT count(*) FROM story_purchases p WHERE p.product_id = pr.id AND p.status = 'PAID')::int AS sold
      FROM products pr JOIN product_versions v ON v.product_id = pr.id AND v.status = 'ACTIVE' LEFT JOIN grades g ON g.id = pr.grade_id
      WHERE NOT pr.archived ORDER BY g.sort NULLS LAST, pr.name LIMIT 2000`);
    return { currency: set?.currency ?? 'AED', online: this.ready(set).length > 0, books: rows };
  }
  async setParentBook(productId: string, d: { on?: boolean; priceCents?: number | null }) {
    const [pr] = await this.rows(sql`SELECT id, name, parent_on, parent_price_cents FROM products WHERE id = ${productId} AND NOT archived`);
    if (!pr) throw new NotFoundException('Product not found');
    const priceCents = d.priceCents !== undefined ? d.priceCents : pr.parent_price_cents;
    const on = d.on ?? pr.parent_on;
    if (on && !(priceCents > 0)) throw new BadRequestException('Set a price first');
    const [v] = await this.rows(sql`SELECT 1 FROM product_versions WHERE product_id = ${productId} AND status = 'ACTIVE'`);
    if (on && !v) throw new BadRequestException('This product has no active version to sell');
    await this.q.execute(sql`UPDATE products SET parent_on = ${on}, parent_price_cents = ${priceCents ?? null}, updated_at = now() WHERE id = ${productId}`);
    const cur = (await this.raw())?.currency ?? 'AED';
    await this.audit.log('payments.book', 'product', productId, `${on ? 'Sold' : 'Not sold'} to parents: “${pr.name}”${priceCents ? ` at ${money(priceCents, cur)}` : ''}`);
    return { ok: true, on, priceCents };
  }

  // ===================== publisher: the payments =====================
  async list(status?: string) {
    const set = await this.raw();
    const rows = await this.rows(sql`SELECT p.*, u.display_name AS student_name, py.display_name AS payer_name, sc.name AS school_name,
        EXISTS (SELECT 1 FROM payment_proofs f WHERE f.purchase_id = p.id) AS has_proof
      FROM story_purchases p JOIN users u ON u.id = p.student_id LEFT JOIN users py ON py.id = p.payer_id JOIN schools sc ON sc.id = p.school_id
      WHERE ${status === 'TODO' ? sql`p.status IN ('PROOF_SENT', 'PENDING', 'BILL_SCHOOL')` : status ? sql`p.status = ${status}` : sql`true`}
      ORDER BY (p.status = 'PROOF_SENT') DESC, p.created_at DESC LIMIT 500`);
    const [t] = await this.rows(sql`SELECT count(*) FILTER (WHERE status = 'PROOF_SENT')::int AS proofs, count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
        count(*) FILTER (WHERE status = 'BILL_SCHOOL')::int AS "billSchool", coalesce(sum(amount_cents) FILTER (WHERE status = 'PAID' AND paid_at > now() - interval '30 days'), 0)::bigint AS "paid30"
      FROM story_purchases`);
    return { items: rows.map((p) => this.view(p, set, false)), totals: { ...t, paid30: Number(t.paid30), currency: set?.currency ?? 'AED' } };
  }
  async approve(id: string, note?: string) {
    const p = await this.row(id);
    if (p.status === 'PAID' && p.product_version_id && !p.pool_id) { await this.markPaid(p, ''); return this.purchase(id); } // the book could not be given before
    if (!['PENDING', 'PROOF_SENT', 'BILL_SCHOOL', 'FAILED'].includes(p.status)) throw new BadRequestException('This payment is already closed');
    await this.markPaid(p, str(note, 500) || (p.method === 'SCHOOL' ? 'The school paid' : 'Money received'));
    return this.purchase(id);
  }
  async reject(id: string, note: string) {
    const p = await this.row(id);
    if (!['PENDING', 'PROOF_SENT', 'BILL_SCHOOL'].includes(p.status)) throw new BadRequestException('This payment is already closed');
    const why = str(note, 500) || 'The money did not arrive';
    await this.q.execute(sql`UPDATE story_purchases SET status = 'REJECTED', reviewed_by = ${this.ctx.userId}, reviewed_at = now(), review_note = ${why}, updated_at = now() WHERE id = ${id}`);
    await this.audit.log('payments.reject', 'story_purchase', id, `Rejected payment ${p.reference}: ${why}`, undefined, undefined, p.school_id);
    if (p.payer_id && p.method !== 'SCHOOL') await this.notes.notify([{ id: p.payer_id }], { kind: 'payment_rejected', title: `Payment not accepted: ${p.title}`, body: `${why}. Reference ${p.reference}. Please contact the school if you think this is wrong.`, link: p.product_id ? '/parent/books' : '/parent/stories' }, { schoolId: p.school_id });
    return this.purchase(id);
  }

  // ===================== school admin: story requests =====================
  async schoolRequests(status = 'PENDING') {
    return this.rows(sql`SELECT r.id, r.status, r.note, r.reply, r.created_at AS "createdAt", r.decided_at AS "decidedAt",
        s.id AS "storyId", s.title, s.level, s.emoji, s.price_cents AS "priceCents", u.id AS "studentId", u.display_name AS "studentName",
        rb.display_name AS "requestedBy", (rb.id <> u.id) AS "byParent",
        (SELECT c.name || CASE WHEN c.section <> '' THEN ' — ' || c.section ELSE '' END FROM enrolments e JOIN classes c ON c.id = e.class_id WHERE e.student_id = u.id AND NOT c.archived LIMIT 1) AS "className"
      FROM story_requests r JOIN stories s ON s.id = r.story_id JOIN users u ON u.id = r.student_id LEFT JOIN users rb ON rb.id = r.requested_by
      WHERE r.school_id = ${this.sid()} ${status === 'ALL' ? sql`` : sql`AND r.status = ${status}`} ORDER BY r.created_at DESC LIMIT 500`);
  }
  async decide(id: string, approve: boolean, reply?: string) {
    const sid = this.sid();
    const [r] = await this.rows(sql`SELECT r.*, s.title, s.price_cents FROM story_requests r JOIN stories s ON s.id = r.story_id WHERE r.id = ${id} AND r.school_id = ${sid}`);
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'PENDING') throw new BadRequestException('Already answered');
    await this.q.execute(sql`UPDATE story_requests SET status = ${approve ? 'APPROVED' : 'DECLINED'}, decided_by = ${this.ctx.userId}, decided_at = now(), reply = ${str(reply, 500)} WHERE id = ${id}`);
    if (approve) {
      // the school gives the story now; the publisher bills the school for it
      const set = await this.raw();
      await this.rows(sql`INSERT INTO story_purchases (publisher_id, school_id, payer_id, student_id, story_id, title, amount_cents, currency, method, reference, status, request_id)
        VALUES (${this.ctx.publisherId}, ${sid}, ${this.ctx.userId}, ${r.student_id}, ${r.story_id}, ${String(r.title).slice(0, 200)}, ${r.price_cents ?? 0}, ${set?.currency ?? 'AED'},
          'SCHOOL', ${await this.newReference()}, 'BILL_SCHOOL', ${id})`);
      await this.q.execute(sql`INSERT INTO story_grants (publisher_id, school_id, student_id, story_id, source, request_id)
        VALUES (${this.ctx.publisherId}, ${sid}, ${r.student_id}, ${r.story_id}, 'SCHOOL', ${id}) ON CONFLICT (student_id, story_id) DO NOTHING`);
    }
    await this.audit.log(approve ? 'stories.request.approve' : 'stories.request.decline', 'story_request', id, `${approve ? 'Gave' : 'Declined'} the story “${r.title}”`, undefined, undefined, sid);
    const msg = (link: string) => (approve
      ? { kind: 'story_new', title: `The school gave “${r.title}”`, body: str(reply, 500) || 'Find it in the stories.', link }
      : { kind: 'story_request', title: `Story request not approved: ${r.title}`, body: str(reply, 500) || 'Please talk to the school.', link });
    await this.notes.notify([{ id: r.student_id }], msg('/learn/stories'));
    if (r.requested_by && r.requested_by !== r.student_id) await this.notes.notify([{ id: r.requested_by }], msg('/parent/stories'));
    return { ok: true };
  }
}
