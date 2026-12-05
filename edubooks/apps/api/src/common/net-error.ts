/**
 * Node's fetch() reports every network problem as just "fetch failed"; the real reason is in `cause`.
 * This turns it into a sentence people can act on.
 */
export function netError(e: any, url?: string): string {
  const host = (() => { try { return url ? new URL(url).host : ''; } catch { return ''; } })();
  const at = host ? ` ${host}` : '';
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return `the server waited too long for${at || ' the link'} (timed out)`;
  const c = e?.cause; const code: string = c?.code ?? c?.errno ?? '';
  const why: Record<string, string> = {
    ENOTFOUND: `the server could not find${at} (check the address)`,
    EAI_AGAIN: `the server could not look up${at} right now (DNS)`,
    ECONNREFUSED: `${host || 'the other side'} refused the connection`,
    ECONNRESET: `the connection to${at} was cut off`,
    ETIMEDOUT: `the server could not reach${at} (timed out) — the hosting may block outgoing connections`,
    UND_ERR_CONNECT_TIMEOUT: `the server could not reach${at} (timed out) — the hosting may block outgoing connections`,
    ENETUNREACH: `the server has no route to${at} — the hosting may block outgoing connections`,
    EHOSTUNREACH: `the server has no route to${at} — the hosting may block outgoing connections`,
    CERT_HAS_EXPIRED: `the security certificate of${at} has expired`,
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: `the security certificate of${at} could not be checked`,
    SELF_SIGNED_CERT_IN_CHAIN: `the security certificate of${at} could not be checked`,
    DEPTH_ZERO_SELF_SIGNED_CERT: `${host || 'the link'} uses a self-signed certificate`,
  };
  if (code && why[code]) return why[code];
  if (e?.message === 'fetch failed') return `the server could not reach${at || ' the link'}${c?.message ? ` (${c.message})` : ''}`;
  return e?.message ?? String(e);
}
