'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Boxes, Package, Plus } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { Money, useMoney } from '@/lib/company';
import { CurriculumGradePicker } from '@/components/curriculum';
import { hasRole, useMe } from '@/lib/session';
import { useAction } from '@/lib/hooks';
import { Badge, Button, Dialog, EmptyState, ErrorBox, Field, Input, PageLoader, Select, Textarea } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { useQueryClient } from '@tanstack/react-query';
import { PageHeader, Table, Td } from '@/components/common';
import { EditionPicker } from '@/components/edition-picker';

function NewProduct({ onClose }: { onClose: () => void }) {
  const money = useMoney();
  const router = useRouter();
  const [f, setF] = useState({ kind: 'BUNDLE' as 'SINGLE' | 'BUNDLE', sku: '', name: '', gradeId: '', description: '', price: '', editionIds: [] as string[] });
  const m = useAction(() => api.post('/commerce/products', { ...f, gradeId: f.gradeId || undefined, price: undefined, priceMinor: f.price === '' ? undefined : Math.round(Number(f.price) * 100) }),
    { ok: 'Product created as a draft version', keys: ['products'], after: (r) => router.push(`/admin/products/${r.id}`) });
  return (
    <Dialog open onOpenChange={onClose} wide title="New product" description="What schools buy. Each sold seat unlocks every book in the product.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
          {(['SINGLE', 'BUNDLE'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setF({ ...f, kind: k, editionIds: [] })} className={`rounded-md py-2 ${f.kind === k ? 'bg-white shadow-sm' : 'text-slate-500'}`}>
              {k === 'SINGLE' ? 'Individual book package' : 'Grade bundle (several books)'}</button>))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="SKU / product code"><Input required value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value.toUpperCase() })} placeholder="KG-BUNDLE" /></Field>
          <Field label="Name" className="sm:col-span-2"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="KG Complete Bundle" /></Field>
        </div>
        <Field label={f.kind === 'SINGLE' ? 'Book edition' : 'Books in the bundle'}><EditionPicker single={f.kind === 'SINGLE'} value={f.editionIds} onChange={(editionIds) => setF({ ...f, editionIds })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><CurriculumGradePicker allowEmpty gradeId={f.gradeId} onChange={(gradeId) => setF({ ...f, gradeId })} /></div>
          <Field label={`Price per student seat (${money.finance.currency})`} hint="Optional"><Input type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        </div>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!f.editionIds.length}>Create draft</Button></div>
      </form>
    </Dialog>
  );
}

export default function ProductsPage() {
  const { data: me } = useMe();
  const [f, setF] = useState({ search: '', kind: '', includeArchived: 'false', withUnpublished: 'true', page: 1 });
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['products', f], queryFn: () => api.get(`/commerce/products${qs({ ...f, pageSize: 200 })}`), placeholderData: keepPreviousData });
  const canEdit = hasRole(me, 'PUBLISHER_ADMIN', 'PUBLISHER_EDITOR');
  const qc = useQueryClient(); const toast = useToast(); const [saving, setSaving] = useState('');
  // ticked = on sale (schools can be given it in orders); unticked = unpublished, kept for licences already sold
  const setOnSale = async (p: any, on: boolean) => {
    setSaving(p.id);
    try { await api.patch(`/commerce/products/${p.id}`, { archived: !on }); await qc.invalidateQueries({ queryKey: ['products'] }); toast(on ? `${p.name} is on sale` : `${p.name} is unpublished — not offered in new orders`); }
    catch (e: any) { toast(e.message, 'err'); } finally { setSaving(''); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Products & bundles" sub="Every published book is a product of its own automatically (📘). Make bundles of several books with New product. Untick “On sale” to unpublish a product. Sold versions are frozen so purchased licences never change silently.">
        {canEdit && <Button onClick={() => setOpen(true)}><Plus className="size-4" />New product</Button>}
      </PageHeader>
      <div className="flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Search name or SKU…" aria-label="Search" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value, page: 1 })} />
        <Select className="w-48" aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="">Singles & bundles</option><option value="SINGLE">Individual books</option><option value="BUNDLE">Bundles</option></Select>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={f.includeArchived === 'true'} onChange={(e) => setF({ ...f, includeArchived: String(e.target.checked) })} />Show archived books</label>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : q.data.items.length === 0 ? <EmptyState icon={<Package className="size-10" />} title="No products yet">Create a product from published book editions.</EmptyState> : (
        <Table head={['On sale', 'Product', 'SKU', 'Type', 'Active version', 'Price / seat', '']}>
          {q.data.items.map((p: any) => (
            <tr key={p.id} className={p.archived ? 'bg-slate-50/60 text-slate-500 hover:bg-slate-50' : 'hover:bg-slate-50'}>
              <Td><input type="checkbox" className="size-4 accent-brand-600" checked={!p.archived} disabled={!canEdit || saving === p.id || p.bookArchived}
                aria-label={`${p.name} on sale`} title={p.bookArchived ? 'The book is archived — restore the book first' : p.archived ? 'Unpublished — tick to put it on sale' : 'On sale — untick to unpublish'} onChange={(e) => setOnSale(p, e.target.checked)} /></Td>
              <Td><Link href={`/admin/products/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700">{p.name}</Link>{p.gradeName && <span className="ml-2 text-xs text-slate-500">{p.gradeName}</span>}</Td>
              <Td className="font-mono text-xs">{p.sku}</Td>
              <Td>{p.kind === 'BUNDLE' ? <Badge tone="info"><Boxes className="size-3" />Bundle</Badge> : p.packageId ? <Badge>📘 Book</Badge> : <Badge>Single</Badge>}</Td>
              <Td>{p.active ? <span>v{p.active.versionNo} · {p.active.items} book{p.active.items === 1 ? '' : 's'}</span> : <span className="text-amber-600">Not on sale</span>}{p.hasDraft && <Badge tone="DRAFT" className="ml-2">draft</Badge>}{p.bookArchived ? <Badge tone="ARCHIVED" className="ml-2">book archived</Badge> : p.archived && <Badge tone="ARCHIVED" className="ml-2">unpublished</Badge>}</Td>
              <Td className="tabular-nums">{p.active ? <Money v={p.active.priceMinor} /> : '—'}</Td>
              <Td className="text-right"><Link href={`/admin/products/${p.id}`} className="text-sm text-brand-600 hover:underline">Open</Link></Td>
            </tr>
          ))}
        </Table>
      )}
      {open && <NewProduct onClose={() => setOpen(false)} />}
    </div>
  );
}
