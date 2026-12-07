'use client';
import { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Button, Dialog, Field, Textarea } from '@/components/ui';

/**
 * "Make it a customer": the sales team (for their demo school) or the demo school's own admin asks the super admin
 * to turn the demo into a customer account. Shows when it was asked, and lets them ask again.
 */
export function AskCustomer({ url, field, requestedAt, keys, label = 'Ask to become a customer', schoolName }: {
  url: string; field: 'note' | 'reason'; requestedAt?: string | null; keys: string[]; label?: string; schoolName?: string;
}) {
  const [open, setOpen] = useState(false); const [note, setNote] = useState('');
  const m = useAction(() => api.post(url, { [field]: note.trim() || undefined }), { ok: 'Request sent to the super admin', keys, after: () => { setOpen(false); setNote(''); } });
  return (
    <>
      {requestedAt
        ? <span className="inline-flex flex-wrap items-center gap-2 text-sm text-emerald-800"><BadgeCheck className="size-4" />Customer request sent {new Date(requestedAt).toLocaleDateString()} — waiting for the super admin
          <button type="button" className="text-xs text-slate-500 underline" onClick={() => setOpen(true)}>send again</button></span>
        : <Button variant="success" onClick={() => setOpen(true)}><BadgeCheck className="size-4" />{label}</Button>}
      {open && (
        <Dialog open onOpenChange={() => setOpen(false)} title="Make this demo a customer?" description={`The super admin gets your request${schoolName ? ` for ${schoolName}` : ''} and turns the demo into a customer account — the same school code, logins and work stay.`}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
            <Field label="Message to the super admin (optional)" hint="e.g. number of students, books wanted, who to call"><Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="success" loading={m.isPending}>Send request</Button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
