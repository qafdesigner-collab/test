'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, ScanFace, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { forgetPasskeyHere, passkeyError, passkeySupported, registerPasskey } from '@/lib/passkey';
import { useT } from '@/lib/i18n';

/** In the profile window: turn face / fingerprint sign-in on for this device, see the devices, turn it off. */
export function PasskeySection() {
  const { t } = useT(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['passkeys'], queryFn: () => api.get<{ id: string; name: string; createdAt: string; lastUsedAt: string | null }[]>('/auth/passkeys') });
  const [can, setCan] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void passkeySupported().then(setCan); }, []);
  const on = async () => { setBusy(true); setMsg(null); try { await registerPasskey(); setMsg(t('Done! Next time, sign in with your face or fingerprint.')); qc.invalidateQueries({ queryKey: ['passkeys'] }); } catch (e) { setMsg(t(passkeyError(e))); } finally { setBusy(false); } };
  const off = async (id: string) => { await api.del(`/auth/passkeys/${id}`); forgetPasskeyHere(); qc.invalidateQueries({ queryKey: ['passkeys'] }); };
  const list = q.data ?? [];
  if (!can && !list.length) return null;
  return (
    <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-start">
      <p className="flex items-center gap-2 font-bold text-slate-800"><ScanFace className="size-5 text-violet-600" />{t('Face / fingerprint sign-in')}</p>
      <p className="mt-1 text-sm text-slate-600">{t('Sign in with your face, fingerprint or the screen lock of this device — no password to type. Your face or fingerprint never leaves the device.')}</p>
      {list.length > 0 && <ul className="mt-3 space-y-1.5">{list.map((k) => (
        <li key={k.id} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
          <Fingerprint className="size-4 shrink-0 text-emerald-600" /><span className="min-w-0 flex-1 truncate font-medium text-slate-800">{k.name}</span>
          <span className="shrink-0 text-xs text-slate-500">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString() : t('not used yet')}</span>
          <button type="button" onClick={() => void off(k.id)} aria-label={t('Turn off')} title={t('Turn off')} className="rounded-lg p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="size-4" /></button>
        </li>))}</ul>}
      {can && <button type="button" onClick={on} disabled={busy} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"><Fingerprint className="size-4" />{busy ? t('Waiting for the device…') : t('Turn on for this device')}</button>}
      {msg && <p className="mt-2 text-sm font-medium text-violet-800">{msg}</p>}
    </div>);
}
