/**
 * Card payment gateways used in the UAE. Each one sends the payer to the gateway's own hosted page
 * (cards, Apple Pay, Google Pay — whatever the merchant account has turned on), and is asked afterwards
 * whether the payment went through. Card numbers never reach this platform.
 * Plain HTTPS calls (no SDKs), so nothing extra is installed.
 */
export type Provider = 'NGENIUS' | 'TELR' | 'STRIPE';
export const PROVIDERS: Record<Provider, { label: string; about: string; fields: { key: string; label: string; secret?: boolean; hint?: string }[] }> = {
  NGENIUS: {
    label: 'N-Genius (Network International)',
    about: 'The card gateway of Network International, used by most UAE banks. Cards, Apple Pay and Google Pay.',
    fields: [
      { key: 'outletRef', label: 'Outlet reference', hint: 'N-Genius portal → Settings → Integrations → Outlets' },
      { key: 'apiKey', label: 'Service account API key', secret: true, hint: 'N-Genius portal → Settings → Integrations → Service accounts' },
    ],
  },
  TELR: {
    label: 'Telr',
    about: 'A UAE payment gateway: cards, Apple Pay and local wallets on Telr’s hosted page.',
    fields: [
      { key: 'storeId', label: 'Store ID' },
      { key: 'authKey', label: 'Authentication key', secret: true, hint: 'Telr merchant admin → Integrations → Hosted payment page' },
    ],
  },
  STRIPE: {
    label: 'Stripe',
    about: 'Stripe Checkout (available to UAE businesses): cards, Apple Pay and Google Pay.',
    fields: [{ key: 'secretKey', label: 'Secret key (sk_live_… or sk_test_…)', secret: true }],
  },
};

export interface CheckoutIn { reference: string; amountCents: number; currency: string; title: string; returnUrl: string; cancelUrl: string; email?: string }
export interface CheckoutOut { providerRef: string; url: string }
export type PayState = 'PAID' | 'PENDING' | 'FAILED';
export interface GatewayConf { config: Record<string, any>; secret: string; sandbox: boolean }

/** One gateway call, with a time limit; a gateway error is turned into a clear message. */
async function call(url: string, init: RequestInit, what: string): Promise<any> {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); }
  catch (e: any) { throw new GatewayError(`Could not reach the payment gateway (${what}): ${e?.message ?? e}`); }
  const text = await res.text();
  let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = body?.error?.message ?? body?.message ?? body?.errors?.[0]?.message ?? text.slice(0, 200);
    throw new GatewayError(`The payment gateway refused (${what}, ${res.status}): ${msg}`);
  }
  return body;
}
export class GatewayError extends Error {}
const form = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)] as [string, string])).toString();

// ---------- N-Genius (Network International) ----------
const ngBase = (sandbox: boolean) => (sandbox ? 'https://api-gateway.sandbox.ngenius-payments.com' : 'https://api-gateway.ngenius-payments.com');
async function ngToken(g: GatewayConf) {
  const r = await call(`${ngBase(g.sandbox)}/identity/auth/access-token`, {
    method: 'POST', headers: { Authorization: `Basic ${g.secret}`, 'Content-Type': 'application/vnd.ni-identity.v1+json', Accept: 'application/vnd.ni-identity.v1+json' },
  }, 'sign in');
  if (!r?.access_token) throw new GatewayError('N-Genius did not give an access token: check the API key');
  return r.access_token as string;
}
const ngOutlet = (g: GatewayConf) => encodeURIComponent(String(g.config.outletRef ?? '').trim());

// ---------- the three gateways ----------
export async function createCheckout(p: Provider, g: GatewayConf, o: CheckoutIn): Promise<CheckoutOut> {
  if (p === 'NGENIUS') {
    const token = await ngToken(g);
    const r = await call(`${ngBase(g.sandbox)}/transactions/outlets/${ngOutlet(g)}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.ni-payment.v2+json', Accept: 'application/vnd.ni-payment.v2+json' },
      body: JSON.stringify({
        action: 'PURCHASE', amount: { currencyCode: o.currency, value: o.amountCents }, merchantOrderReference: o.reference,
        ...(o.email ? { emailAddress: o.email } : {}),
        merchantAttributes: { redirectUrl: o.returnUrl, cancelUrl: o.cancelUrl, skipConfirmationPage: true },
      }),
    }, 'new order');
    const url = r?._links?.payment?.href;
    if (!r?.reference || !url) throw new GatewayError('N-Genius did not return a payment page');
    return { providerRef: r.reference, url };
  }
  if (p === 'TELR') {
    const r = await call('https://secure.telr.com/gateway/order.json', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form({
        method: 'create', store: String(g.config.storeId ?? '').trim(), authkey: g.secret, framed: 0,
        'order[cartid]': o.reference, 'order[test]': g.sandbox ? 1 : 0, 'order[amount]': (o.amountCents / 100).toFixed(2), 'order[currency]': o.currency,
        'order[description]': o.title.slice(0, 63), 'return[authorised]': o.returnUrl, 'return[declined]': o.returnUrl, 'return[cancelled]': o.cancelUrl,
      }),
    }, 'new order');
    if (r?.error) throw new GatewayError(`Telr: ${r.error.message ?? ''} ${r.error.note ?? ''}`.trim());
    if (!r?.order?.ref || !r?.order?.url) throw new GatewayError('Telr did not return a payment page');
    return { providerRef: r.order.ref, url: r.order.url };
  }
  const r = await call('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', headers: { Authorization: `Bearer ${g.secret}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({
      mode: 'payment', client_reference_id: o.reference, 'metadata[reference]': o.reference,
      'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': o.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': o.amountCents, 'line_items[0][price_data][product_data][name]': o.title.slice(0, 200),
      success_url: o.returnUrl, cancel_url: o.cancelUrl, ...(o.email ? { customer_email: o.email } : {}),
    }),
  }, 'new checkout');
  if (!r?.id || !r?.url) throw new GatewayError('Stripe did not return a payment page');
  return { providerRef: r.id, url: r.url };
}

/** Ask the gateway whether the payment went through. */
export async function checkPayment(p: Provider, g: GatewayConf, providerRef: string): Promise<PayState> {
  if (p === 'NGENIUS') {
    const token = await ngToken(g);
    const r = await call(`${ngBase(g.sandbox)}/transactions/outlets/${ngOutlet(g)}/orders/${encodeURIComponent(providerRef)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.ni-payment.v2+json' },
    }, 'order status');
    const state = String(r?._embedded?.payment?.[0]?.state ?? r?.state ?? '').toUpperCase();
    if (['PURCHASED', 'CAPTURED', 'AUTHORISED'].includes(state)) return 'PAID';
    if (['FAILED', 'DECLINED', 'CANCELLED', 'REVERSED'].includes(state)) return 'FAILED';
    return 'PENDING';
  }
  if (p === 'TELR') {
    const r = await call('https://secure.telr.com/gateway/order.json', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form({ method: 'check', store: String(g.config.storeId ?? '').trim(), authkey: g.secret, 'order[ref]': providerRef }),
    }, 'order status');
    if (r?.error) throw new GatewayError(`Telr: ${r.error.message ?? ''}`.trim());
    const code = Number(r?.order?.status?.code);
    if (code === 3 || code === 2) return 'PAID'; // paid, or authorised
    if (code === -1 || code === -2 || code === -3 || code === -4) return 'FAILED'; // expired, cancelled, declined
    return 'PENDING';
  }
  const r = await call(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, { headers: { Authorization: `Bearer ${g.secret}` } }, 'checkout status');
  if (r?.payment_status === 'paid' || r?.payment_status === 'no_payment_required') return 'PAID';
  if (r?.status === 'expired') return 'FAILED';
  return 'PENDING';
}

/** A test call when the publisher saves the settings: can we sign in with these keys? */
export async function testGateway(p: Provider, g: GatewayConf): Promise<void> {
  if (p === 'NGENIUS') { await ngToken(g); return; }
  if (p === 'STRIPE') { await call('https://api.stripe.com/v1/balance', { headers: { Authorization: `Bearer ${g.secret}` } }, 'test'); return; }
  // Telr has no plain "who am I" call: a status check of an unknown order answers with an error that tells keys apart
  const r = await call('https://secure.telr.com/gateway/order.json', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form({ method: 'check', store: String(g.config.storeId ?? '').trim(), authkey: g.secret, 'order[ref]': '0' }),
  }, 'test');
  if (r?.error && /auth|store/i.test(`${r.error.message} ${r.error.note}`)) throw new GatewayError(`Telr: ${r.error.message ?? ''} ${r.error.note ?? ''}`.trim());
}
