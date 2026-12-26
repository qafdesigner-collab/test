import nodemailer from 'nodemailer';

/* Sends what is waiting in "outbox". Passwords and keys come only from the environment of the server: they are never in the database, in a backup or in a log.
   A message is tried again by itself only when it is certain that it did not go out. If the line broke after the text was handed over, a person decides, so nobody gets it twice. */
const WAIT = [1, 5, 30, 120], TRIES = WAIT.length + 1; // minutes

export function readEnv(env = process.env) {
  const email = env.SMTP_HOST && env.MAIL_FROM ? { host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || 587, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM, plain: env.SMTP_PLAIN === '1' } : null;
  const whatsapp = env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID ? { token: env.WHATSAPP_TOKEN, phone: env.WHATSAPP_PHONE_ID, version: env.WHATSAPP_VERSION || 'v26.0', url: env.WHATSAPP_URL || 'https://graph.facebook.com' } : null;
  return { email, whatsapp };
}
class SendError extends Error { constructor(message, how) { super(message); this.how = how; } } // how: retry, unsure or fail

function mailer(c) {
  // Outside this computer the password travels only over an encrypted line. SMTP_PLAIN=1 is for a mail server on the same machine.
  const line = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465 && !c.plain, ignoreTLS: c.plain, auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15e3, greetingTimeout: 15e3, socketTimeout: 60e3, disableFileAccess: true, disableUrlAccess: true });
  return async m => {
    try { return (await line.sendMail({ from: c.from, to: m.addr, subject: m.subject, text: m.body })).messageId; } catch (e) {
      const before = e.code === 'EDNS' || ['connect', 'getaddrinfo'].includes(e.syscall) || /^(Connection timeout|Greeting never received)/.test(e.message);
      throw new SendError(e.message, before || (e.responseCode >= 400 && e.responseCode < 500) ? 'retry' : e.responseCode || ['EAUTH', 'ETLS', 'EENVELOPE', 'EMESSAGE'].includes(e.code) ? 'fail' : 'unsure');
    }
  };
}
const SLOW_DOWN = [4, 80007, 130429, 131056];
function whatsapp(c, fetch) {
  return async m => {
    const x = JSON.parse(m.template);
    let res, data;
    try {
      res = await fetch(`${c.url}/${c.version}/${c.phone}/messages`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30e3), headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: m.addr, type: 'template', template: { name: x.name, language: { code: x.lang }, ...x.params.length ? { components: [{ type: 'body', parameters: x.params.map(text => ({ type: 'text', text })) }] } : {} } }) });
      data = await res.json().catch(() => ({}));
    } catch (e) { throw new SendError(e.cause?.message ?? e.message, ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(e.cause?.code) ? 'retry' : 'unsure'); }
    if (res.ok && data.messages?.[0]?.id) return data.messages[0].id;
    const e = data.error ?? {};
    throw new SendError(`${e.code ?? res.status}: ${e.error_data?.details ?? e.message ?? 'no answer'}`, res.status === 429 || SLOW_DOWN.includes(e.code) ? 'retry' : res.ok || res.status >= 500 ? 'unsure' : 'fail');
  };
}

export function createPost(db, env, fetch = globalThis.fetch) {
  const c = readEnv(env), send = { email: c.email && mailer(c.email), whatsapp: c.whatsapp && whatsapp(c.whatsapp, fetch) }, secrets = [c.email?.pass, c.whatsapp?.token].filter(Boolean);
  const clean = v => secrets.reduce((a, x) => a.replaceAll(x, '***'), String(v ?? '')).replace(/\s+/g, ' ').slice(0, 300);
  // The program stopped while these were going out. Nobody knows whether they arrived.
  db.run("UPDATE outbox SET status='unsure', error='The program stopped while sending' WHERE status='sending'");
  let busy = null;
  async function work(clock, now) {
    const ready = Object.keys(send).filter(k => send[k]); if (!ready.length) return 0;
    const list = db.all(`SELECT id FROM outbox WHERE status='queued' AND next_at<=? AND channel IN (${ready.map(() => '?')}) ORDER BY id LIMIT 30`, clock, ...ready);
    for (const { id } of list) {
      // Taking it is one step, so a message that somebody cancels at the same moment is not sent.
      if (!db.run("UPDATE outbox SET status='sending', tries=tries+1 WHERE id=? AND status='queued'", id).changes) continue;
      const m = db.get('SELECT * FROM outbox WHERE id=?', id);
      try { const remote = await send[m.channel](m); db.run("UPDATE outbox SET status='sent', done_at=?, error='', remote_id=? WHERE id=?", now, clean(remote), id); } catch (e) {
        const again = e.how === 'retry' && m.tries < TRIES;
        db.run('UPDATE outbox SET status=?, error=?, next_at=?, done_at=? WHERE id=?', again ? 'queued' : e.how === 'unsure' ? 'unsure' : 'failed', clean(e.message), again ? clock + WAIT[m.tries - 1] * 60e3 : 0, again ? null : now, id);
      }
    }
    return list.length;
  }
  return { ready: { email: Boolean(send.email), whatsapp: Boolean(send.whatsapp) }, from: c.email?.from ?? '', flush: (clock, now) => busy ??= work(clock, now).finally(() => { busy = null; }) };
}
