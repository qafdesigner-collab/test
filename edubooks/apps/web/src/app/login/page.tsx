'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Fingerprint, KeyRound, ScanFace, School } from 'lucide-react';
import { passkeyError, passkeyOnHere, passkeySignIn, passkeySupported, registerPasskey } from '@/lib/passkey';
import { api } from '@/lib/api';
import { homeFor, Me } from '@/lib/session';
import { useBranding, type Branding } from '@/lib/branding';
import { Button, ErrorBox, Field, Input } from '@/components/ui';
import { LangScope, LangSwitch, useT } from '@/lib/i18n';
import { LoginLayout, useNarrow } from '@/components/login-layout';
import { DEFAULT_DESIGN } from '@/lib/login-design';

function LoginForm() {
  const { t } = useT();
  const router = useRouter(); const params = useSearchParams(); const qc = useQueryClient();
  // Publisher staff sign in through a small, quiet button (or /login?staff=1); schools see only the school login.
  const [staff, setStaff] = useState(params.get('staff') === '1');
  // QR login cards open /login?school=CODE&u=username with these filled in
  const [form, setForm] = useState({ schoolCode: params.get('school') ?? '', username: params.get('u') ?? '', password: '' });
  const [error, setError] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  // Remember me: stay signed in on this device, and the school code and login ID are filled in next time
  const [remember, setRemember] = useState(true);
  const [faceHere, setFaceHere] = useState(false); const [canFace, setCanFace] = useState(false); const [offer, setOffer] = useState<Me | null>(null); const [faceMsg, setFaceMsg] = useState<string | null>(null);
  useEffect(() => {
    try {
      setRemember(localStorage.getItem('kg-remember') !== '0');
      const saved = JSON.parse(localStorage.getItem('kg-login') || 'null');
      if (saved && !params.get('u') && !params.get('school')) setForm((f) => ({ ...f, schoolCode: saved.schoolCode ?? '', username: saved.username ?? '' }));
    } catch { /* private mode */ }
    void passkeySupported().then((ok) => { setCanFace(ok); setFaceHere(ok && passkeyOnHere()); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (me: Me) => { const next = params.get('next'); router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(me)); };
  const signedIn = async (allowOffer: boolean) => {
    const me = await api.get<Me>('/auth/me'); qc.setQueryData(['me'], me);
    // offer face / fingerprint for next time on devices that have it (once; “Not now” is remembered)
    let skip = false; try { skip = localStorage.getItem('kg-face-offer') === 'no'; } catch { /* ignore */ }
    if (allowOffer && canFace && !passkeyOnHere() && !skip) { setOffer(me); return; }
    go(me);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await api.post('/auth/login', { ...form, schoolCode: staff ? undefined : form.schoolCode, remember });
      try {
        localStorage.setItem('kg-remember', remember ? '1' : '0');
        if (remember && !staff) localStorage.setItem('kg-login', JSON.stringify({ schoolCode: form.schoolCode, username: form.username })); else if (!remember) localStorage.removeItem('kg-login');
      } catch { /* private mode */ }
      await signedIn(true);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const face = async () => {
    setBusy(true); setError(null); setFaceMsg(null);
    try { await passkeySignIn(remember); await signedIn(false); }
    catch (e: any) { if (e?.status) setError(e); else setFaceMsg(t(passkeyError(e))); setFaceHere(passkeyOnHere()); }
    finally { setBusy(false); }
  };
  if (offer) return (
    <div className="space-y-4 text-center">
      <span className="mx-auto grid size-16 place-items-center rounded-3xl bg-violet-100 text-violet-700"><ScanFace className="size-9" /></span>
      <h2 className="text-2xl font-bold text-slate-900">{t('Sign in faster next time?')}</h2>
      <p className="text-slate-600">{t('Use your face, fingerprint or screen lock on this device instead of typing your password.')}</p>
      {faceMsg && <p className="text-sm text-rose-700">{faceMsg}</p>}
      <Button className="w-full" loading={busy} onClick={async () => { setBusy(true); setFaceMsg(null); try { await registerPasskey(); go(offer); } catch (e) { setFaceMsg(t(passkeyError(e))); } finally { setBusy(false); } }}><Fingerprint className="size-4" />{t('Turn on face / fingerprint')}</Button>
      <button type="button" className="text-sm font-medium text-slate-600 hover:text-slate-900" onClick={() => { try { localStorage.setItem('kg-face-offer', 'no'); } catch { /* ignore */ } go(offer); }}>{t('Not now')}</button>
    </div>);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <form onSubmit={submit} className="space-y-4">
      {!staff ? (
        <div className="mb-2 flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-600 text-white shadow"><School className="size-7" /></span>
          <div><h2 className="text-3xl font-bold text-slate-900">{t('School login')}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{t('Students, parents, teachers and school admins')}</p></div>
        </div>
      ) : (
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800"><KeyRound className="size-5" />{t('Publisher staff')}</h2>
          <button type="button" onClick={() => setStaff(false)} className="flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-3.5 rtl:rotate-180" />{t('School login')}</button>
        </div>)}
      {faceHere && !staff && (<>
        <button type="button" onClick={face} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3 text-base font-semibold text-white shadow hover:brightness-110 disabled:opacity-60">
          <ScanFace className="size-5" />{t('Sign in with face / fingerprint')}</button>
        {faceMsg && <p className="text-center text-sm text-rose-700">{faceMsg}</p>}
        <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-slate-400"><span className="h-px flex-1 bg-slate-200" />{t('or with your password')}<span className="h-px flex-1 bg-slate-200" /></div>
      </>)}
      {!staff && <Field label={t('School code')}><Input required dir="ltr" value={form.schoolCode} onChange={set('schoolCode')} placeholder={t('e.g. SUN01')} autoComplete="organization" /></Field>}
      <Field label={t('Login ID or email')}><Input required dir="ltr" value={form.username} onChange={set('username')} autoComplete="username" /></Field>
      <Field label={t('Password')}><Input required dir="ltr" type="password" value={form.password} onChange={set('password')} autoComplete="current-password" /></Field>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t('Remember me on this device')}</label>
      {error ? <ErrorBox error={error} /> : null}
      <Button type="submit" loading={busy} className="w-full">{t('Sign in')}</Button>
      {!staff && <div className="flex justify-end"><button type="button" onClick={() => setStaff(true)} title={t('Publisher staff')} aria-label={t('Publisher staff')}
        className="rounded-full p-1.5 text-slate-300 hover:bg-slate-100 hover:text-slate-500"><KeyRound className="size-3.5" /></button></div>}
    </form>
  );
}

export default function LoginPage() { return <LangScope><LoginScreen /></LangScope>; }

function LoginScreen() {
  const b = useBranding(); const narrow = useNarrow();
  // Wait for the saved design before drawing anything, so the built-in page never flashes first.
  const q = useQuery({ queryKey: ['branding'], queryFn: () => api.get<Branding>('/branding'), staleTime: 5 * 60_000, retry: 1 });
  const [mounted, setMounted] = useState(false); const [late, setLate] = useState(false);
  useEffect(() => { setMounted(true); const id = setTimeout(() => setLate(true), 5000); return () => clearTimeout(id); }, []);
  if (!mounted || (!q.isFetched && !late)) return <div className="grid min-h-dvh place-items-center bg-white" aria-busy="true"><span className="sr-only">Loading…</span><span className="kg-late"><span className="block size-8 animate-spin rounded-full border-[3px] border-slate-200 border-t-slate-400" /></span></div>;
  // the page the super admin designed (Branding → Login page), or the standard one
  const design = b.loginDesign ?? DEFAULT_DESIGN;
  return (
    <LoginLayout design={design} narrow={narrow} form={<Suspense><LoginForm /></Suspense>}
      corner={<LangSwitch className="absolute end-4 top-4 z-10 border border-slate-300 bg-white text-slate-700 hover:bg-slate-50" />} />
  );
}
