'use client';
import { api } from '@/lib/api';

/** Face / fingerprint sign-in with passkeys (WebAuthn): the face or fingerprint never leaves the device. */
const toBuf = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const toB64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const FLAG = 'kg-passkey';

/** True when this phone / tablet / computer can unlock with the face, a fingerprint or the device PIN. */
export async function passkeySupported() {
  try { return !!window.PublicKeyCredential && window.isSecureContext && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
/** Remembered on this device after face / fingerprint sign-in was turned on here. */
export const passkeyOnHere = () => { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } };
const setOnHere = (on: boolean) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* private mode */ } };

/** Turns it on for the device in the person's hand (they are signed in). */
export async function registerPasskey() {
  const o = await api.post<any>('/auth/passkeys/options', {});
  const pk = o.publicKey;
  const cred = await navigator.credentials.create({ publicKey: {
    ...pk, challenge: toBuf(pk.challenge), user: { ...pk.user, id: toBuf(pk.user.id) },
    excludeCredentials: pk.excludeCredentials.map((c: any) => ({ ...c, id: toBuf(c.id) })),
  } }) as PublicKeyCredential | null;
  if (!cred) throw new Error('Cancelled');
  const r = cred.response as AuthenticatorAttestationResponse;
  await api.post('/auth/passkeys', { token: o.token, clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject) });
  setOnHere(true);
}

/** Signs in with the face / fingerprint (the device shows its own prompt). */
export async function passkeySignIn(remember: boolean) {
  const o = await api.post<any>('/auth/passkey-login/options', {});
  const cred = await navigator.credentials.get({ publicKey: { ...o.publicKey, challenge: toBuf(o.publicKey.challenge), allowCredentials: [] } }) as PublicKeyCredential | null;
  if (!cred) throw new Error('Cancelled');
  const r = cred.response as AuthenticatorAssertionResponse;
  try {
    await api.post('/auth/passkey-login', { token: o.token, credentialId: toB64u(cred.rawId), clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), remember });
  } catch (e: any) { if (e?.status === 401) setOnHere(false); throw e; }
  setOnHere(true);
}
export const forgetPasskeyHere = () => setOnHere(false);

/** A friendly message for the device's own errors (cancelled, timed out, not allowed). */
export function passkeyError(e: any): string {
  const n = e?.name;
  if (n === 'NotAllowedError' || e?.message === 'Cancelled') return 'Face / fingerprint sign-in was cancelled or timed out.';
  if (n === 'InvalidStateError') return 'Face / fingerprint sign-in is already on for this device.';
  if (n === 'SecurityError') return 'Face / fingerprint sign-in needs the secure (https) address of this site.';
  return e?.message || 'Face / fingerprint sign-in did not work on this device.';
}
