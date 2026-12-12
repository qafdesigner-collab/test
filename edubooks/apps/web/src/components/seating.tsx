'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownAZ, Copy, Eraser, LayoutGrid, Plus, Printer, Redo2, RotateCw, Save, Search, Shuffle, Star, Trash2, Undo2, Users, X } from 'lucide-react';
import { api } from '@/lib/api';
import { className as clsName } from '@/lib/lms';
import { usePrintBrand } from '@/lib/branding';
import { printSeatingPlan } from '@/lib/print-docs';
import { allSeats, autoSeat, centre, fit, hasSeats, seatNames, initials, KINDS, layout, LAYOUTS, make, rotate, SEAT_H, SEAT_W,
  type Item, type ItemType, type Plan, type Room, type Student } from '@/lib/seating';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBox, Field, Input, PageLoader, Select, cn } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';

const m = (u: number) => `${(u / 10).toLocaleString(undefined, { maximumFractionDigits: 1 })} m`;
const PALETTE: { type: ItemType; seats?: number; label: string }[] = [
  { type: 'desk', seats: 1, label: 'Desk for 1' }, { type: 'desk', seats: 2, label: 'Desk for 2' }, { type: 'rect', label: 'Long table' },
  { type: 'square', label: 'Square table' }, { type: 'round', label: 'Round table' }, { type: 'teacher', label: 'Teacher’s desk' },
  { type: 'board', label: 'Board' }, { type: 'door', label: 'Door' }, { type: 'window', label: 'Window' }, { type: 'cupboard', label: 'Cupboard' },
  { type: 'shelf', label: 'Book shelf' }, { type: 'plant', label: 'Plant' }, { type: 'text', label: 'Label' },
];

// ======================================================================== the drawing
type Drag = { kind: 'student'; id: string; from: string | null } | { kind: 'new'; type: ItemType; seats?: number };

/** Draws a plan. With `edit`, items can be dragged, turned and resized, and students dropped on seats. */
export function PlanSvg({ plan, students, edit, selected, onSelect, onChange, onStart, onEnd, highlight, pick, onSeatTap, onStudentDrag, svgRef, compact }: {
  plan: Plan; students: Map<string, Student>; edit?: boolean; selected?: string | null; onSelect?: (id: string | null) => void;
  onChange?: (p: Plan) => void; onStart?: () => void; onEnd?: () => void; highlight?: string | null; pick?: string | null;
  onSeatTap?: (key: string) => void; onStudentDrag?: (e: React.PointerEvent, id: string, from: string) => void; svgRef?: React.Ref<SVGSVGElement>; compact?: boolean;
}) {
  const own = useRef<SVGSVGElement | null>(null);
  const { room, items, seats } = plan;
  const pt = (e: { clientX: number; clientY: number }) => {
    const s = own.current!; const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const r = p.matrixTransform(s.getScreenCTM()!.inverse()); return [r.x, r.y] as const;
  };
  const snap = (v: number) => Math.round(v * 2) / 2;
  /** Moves, resizes, turns an item, or resizes the room, following the pointer. */
  const track = (e: React.PointerEvent, what: 'move' | 'size' | 'turn' | 'room', it?: Item) => {
    if (!edit || !onChange) return;
    e.stopPropagation(); e.preventDefault();
    const [x0, y0] = pt(e); let moved = false;
    const move = (ev: PointerEvent) => {
      const [x, y] = pt(ev); const dx = x - x0; const dy = y - y0;
      if (!moved) { if (Math.hypot(dx, dy) < 0.4) return; moved = true; onStart?.(); }
      if (what === 'room') { onChange({ ...plan, room: { w: Math.max(20, Math.min(300, snap(room.w + dx))), h: Math.max(20, Math.min(300, snap(room.h + dy))) } }); return; }
      const next = items.map((i) => {
        if (i.id !== it!.id) return i;
        if (what === 'move') return { ...i, x: Math.max(-i.w / 2, Math.min(room.w - i.w / 2, snap(it!.x + dx))), y: Math.max(-i.h / 2, Math.min(room.h - i.h / 2, snap(it!.y + dy))) };
        if (what === 'turn') { const [cx, cy] = centre(it!); const a = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90; return { ...i, rot: ((Math.round(a / 15) * 15) % 360 + 360) % 360 }; }
        // resize from the far corner, the near corner stays where it is
        const [lx, ly] = rotate([dx, dy], -it!.rot); let w = Math.max(1.5, snap(it!.w + lx)); let h = Math.max(1, snap(it!.h + ly));
        if (it!.type === 'round' || it!.type === 'plant') { w = Math.max(w, h); h = w; }
        const [cx0, cy0] = centre(it!); const [ax, ay] = rotate([-it!.w / 2, -it!.h / 2], it!.rot); const [bx, by] = rotate([w / 2, h / 2], it!.rot);
        const cx = cx0 + ax + bx; const cy = cy0 + ay + by; return { ...i, w, h, x: cx - w / 2, y: cy - h / 2 };
      });
      onChange({ ...plan, items: next });
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (moved) onEnd?.(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
    if (what !== 'room') onSelect?.(it!.id);
  };
  const pad = compact ? 1 : 5;
  const seatList = allSeats(items);
  const short = useMemo(() => seatNames([...students.values()]), [students]);
  return (
    <svg ref={(el) => { own.current = el; if (typeof svgRef === 'function') svgRef(el); else if (svgRef) (svgRef as any).current = el; }}
      viewBox={`${-pad} ${-pad} ${room.w + pad * 2} ${room.h + pad * 2}`} className={cn('block w-full select-none', edit && 'touch-none')} role="img"
      aria-label={`Seating plan, room ${m(room.w)} by ${m(room.h)}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect?.(null); }} style={{ fontFamily: 'system-ui, sans-serif' }}>
      <defs><pattern id="sgrid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#e2e8f0" strokeWidth="0.15" /></pattern></defs>
      <rect x={0} y={0} width={room.w} height={room.h} fill="#fff" onPointerDown={() => onSelect?.(null)} />
      {!compact && <rect x={0} y={0} width={room.w} height={room.h} fill="url(#sgrid)" pointerEvents="none" />}
      <rect x={0} y={0} width={room.w} height={room.h} fill="none" stroke="#334155" strokeWidth={compact ? 0.6 : 0.8} pointerEvents="none" />
      {!compact && <g data-ui fontSize={1.6} fill="#64748b" pointerEvents="none"><text x={room.w / 2} y={-1.6} textAnchor="middle">{m(room.w)} · front</text>
        <text x={room.w + 1.6} y={room.h / 2} textAnchor="middle" transform={`rotate(90 ${room.w + 1.6} ${room.h / 2})`}>{m(room.h)}</text></g>}
      {items.map((it) => <ItemShape key={it.id} it={it} on={selected === it.id} edit={!!edit} onDown={(e) => track(e, 'move', it)} compact={compact} />)}
      {seatList.map((s) => {
        const sid = seats[s.key]; const st = sid ? students.get(sid) : undefined; const hot = !!highlight && sid === highlight;
        return (
          <g key={s.key} data-seat={s.key} transform={`translate(${s.x} ${s.y})`} className={cn(edit && (st ? 'cursor-grab' : pick ? 'cursor-pointer' : ''))}
            onPointerDown={(e) => { if (!edit) return; e.stopPropagation(); if (st && onStudentDrag) onStudentDrag(e, st.id, s.key); else if (pick) onSeatTap?.(s.key); }}>
            <rect x={-SEAT_W / 2} y={-SEAT_H / 2} width={SEAT_W} height={SEAT_H} rx={1.1} fill={hot ? '#fde047' : st ? '#e0e7ff' : pick ? '#ecfdf5' : '#f8fafc'}
              stroke={hot ? '#a16207' : st ? '#6366f1' : pick ? '#10b981' : '#94a3b8'} strokeWidth={hot ? 0.5 : 0.25} strokeDasharray={st || pick ? undefined : '0.6 0.4'} />
            {st ? <><text y={compact ? 0.7 : 0.5} textAnchor="middle" fontSize={compact ? 2 : Math.min(1.45, 8.6 / Math.max(1, (short.get(st.id) ?? '').length))} fontWeight={600} fill="#1e1b4b" pointerEvents="none">{compact ? initials(st.displayName) : short.get(st.id)}</text>
              <title>{st.displayName}</title></> : !compact && <text y={0.55} textAnchor="middle" fontSize={1.3} fill="#94a3b8" pointerEvents="none">+</text>}
          </g>
        );
      })}
      {edit && selected && (() => { const it = items.find((i) => i.id === selected); if (!it) return null;
        const [cx, cy] = centre(it); const [hx, hy] = rotate([it.w / 2, it.h / 2], it.rot); const [tx, ty] = rotate([0, -it.h / 2 - 4], it.rot);
        return (<g data-ui>
          <line x1={cx} y1={cy} x2={cx + tx} y2={cy + ty} stroke="#6366f1" strokeWidth={0.2} pointerEvents="none" />
          <circle cx={cx + tx} cy={cy + ty} r={1.3} fill="#fff" stroke="#6366f1" strokeWidth={0.35} className="cursor-alias" onPointerDown={(e) => track(e, 'turn', it)}><title>Drag to turn</title></circle>
          <rect x={cx + hx - 1.1} y={cy + hy - 1.1} width={2.2} height={2.2} fill="#6366f1" className="cursor-nwse-resize" onPointerDown={(e) => track(e, 'size', it)}><title>Drag to resize</title></rect>
        </g>); })()}
      {edit && <rect data-ui x={room.w - 1.4} y={room.h - 1.4} width={2.8} height={2.8} rx={0.4} fill="#334155" className="cursor-nwse-resize" onPointerDown={(e) => track(e, 'room')}><title>Drag to change the room size</title></rect>}
    </svg>
  );
}

function ItemShape({ it, on, edit, onDown, compact }: { it: Item; on: boolean; edit: boolean; onDown: (e: React.PointerEvent) => void; compact?: boolean }) {
  const k = KINDS[it.type]; const [cx, cy] = centre(it);
  const sel = on ? { stroke: '#4f46e5', strokeWidth: 0.6 } : { stroke: k.stroke, strokeWidth: 0.3 };
  const label = it.label ?? (it.type === 'desk' || it.type === 'rect' || it.type === 'square' || it.type === 'round' ? '' : k.label);
  const fs = Math.max(1.1, Math.min(1.8, it.h * 0.45, (it.w / Math.max(4, label.length)) * 1.7));
  let shape: React.ReactNode;
  if (it.type === 'round' || it.type === 'plant') shape = <ellipse cx={it.w / 2} cy={it.h / 2} rx={it.w / 2} ry={it.h / 2} fill={k.fill} {...sel} />;
  else if (it.type === 'door') shape = <><rect width={it.w} height={it.h} fill={k.fill} {...sel} /><path d={`M0 ${it.h} L0 ${it.h + it.w} M${it.w} ${it.h} A${it.w} ${it.w} 0 0 1 0 ${it.h + it.w}`} fill="none" stroke="#a8a29e" strokeWidth={0.2} strokeDasharray="0.6 0.4" /></>;
  else if (it.type === 'text') shape = <rect width={it.w} height={it.h} fill="transparent" {...sel} strokeDasharray={on ? undefined : '0.6 0.4'} strokeOpacity={edit || on ? 1 : 0} />;
  else shape = <rect width={it.w} height={it.h} rx={it.type === 'board' || it.type === 'window' ? 0.2 : 0.8} fill={k.fill} {...sel} />;
  return (
    <g transform={`rotate(${it.rot} ${cx} ${cy}) translate(${it.x} ${it.y})`} onPointerDown={onDown} className={cn(edit && 'cursor-move')}>
      {shape}
      {!compact && label && it.h >= 1 && <text x={it.w / 2} y={it.type === 'board' || it.type === 'window' || it.type === 'door' ? it.h + fs * 1.05 : it.h / 2 + fs * 0.35} textAnchor="middle" fontSize={fs}
        fill={it.type === 'board' || it.type === 'window' || it.type === 'door' ? '#475569' : '#1e293b'} pointerEvents="none">{label}</text>}
    </g>
  );
}

// ======================================================================== the editor
type Snap = Plan;
export function SeatingEditor({ planId, onClose }: { planId: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['seatingPlan', planId], queryFn: () => api.get<any>(`/seating/${planId}`) });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  return <Editor key={q.data.id + q.data.updatedAt} data={q.data} onClose={onClose} />;
}

function Editor({ data, onClose }: { data: any; onClose: () => void }) {
  const [plan, setPlan] = useState<Plan>({ room: data.room, items: data.items, seats: data.seats });
  const [name, setName] = useState<string>(data.name);
  const [sel, setSel] = useState<string | null>(null); const [pick, setPick] = useState<string | null>(null); const [hl, setHl] = useState<string | null>(null);
  const [past, setPast] = useState<Snap[]>([]); const [future, setFuture] = useState<Snap[]>([]); const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(''); const [ghost, setGhost] = useState<{ x: number; y: number; text: string } | null>(null); const [find, setFind] = useState('');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const qc = useQueryClient(); const toast = useToast(); const brand = usePrintBrand();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const before = useRef<Snap | null>(null);
  const canEdit: boolean = data.canEdit;
  const roster: Student[] = data.roster;
  const students = useMemo(() => new Map(roster.map((s) => [s.id, s])), [roster]);
  const seatOf = useMemo(() => new Map(Object.entries(plan.seats).map(([k, v]) => [v, k])), [plan.seats]);
  const seatCount = allSeats(plan.items).length;

  /** Every change goes through here, so it can be undone. */
  const commit = useCallback((next: Plan) => { setPast((p) => [...p.slice(-60), plan]); setFuture([]); setPlan(next); setDirty(true); }, [plan]);
  const live = (next: Plan) => { setPlan(next); setDirty(true); };
  const start = () => { before.current = plan; };
  const end = () => { const b = before.current; if (b) { setPast((p) => [...p.slice(-60), b]); setFuture([]); } before.current = null; };
  const undo = () => { if (!past.length) return; setFuture((f) => [plan, ...f]); setPlan(past[past.length - 1]); setPast(past.slice(0, -1)); setDirty(true); };
  const redo = () => { if (!future.length) return; setPast((p) => [...p, plan]); setPlan(future[0]); setFuture(future.slice(1)); setDirty(true); };

  const item = plan.items.find((i) => i.id === sel) ?? null;
  const setItem = (p: Partial<Item>, refit = false) => commit({ ...plan, items: plan.items.map((i) => (i.id === sel ? (refit ? fit({ ...i, ...p }) : { ...i, ...p }) : i)), seats: refit ? dropSeats(plan, sel!, p.seats) : plan.seats });
  const dropSeats = (p: Plan, id: string, keep?: number) => Object.fromEntries(Object.entries(p.seats).filter(([k]) => { const [i, n] = k.split(':'); return i !== id || (keep !== undefined && Number(n) < keep); }));
  const remove = (id: string) => { commit({ ...plan, items: plan.items.filter((i) => i.id !== id), seats: dropSeats(plan, id) }); setSel(null); };
  const duplicate = (it: Item) => { const c = { ...make(it.type, 0, 0, it.seats, it.rot), w: it.w, h: it.h, label: it.label }; c.x = Math.min(plan.room.w - it.w, it.x + 3); c.y = Math.min(plan.room.h - it.h, it.y + 3); commit({ ...plan, items: [...plan.items, c] }); setSel(c.id); };
  const add = (type: ItemType, seats?: number, at?: [number, number]) => {
    const it = make(type, 0, 0, seats);
    const [x, y] = at ?? [plan.room.w / 2 + ((plan.items.length * 3) % 15) - 7, plan.room.h / 2 + ((plan.items.length * 2) % 10) - 5];
    it.x = Math.max(0, Math.min(plan.room.w - it.w, Math.round((x - it.w / 2) * 2) / 2)); it.y = Math.max(0, Math.min(plan.room.h - it.h, Math.round((y - it.h / 2) * 2) / 2));
    commit({ ...plan, items: [...plan.items, it] }); setSel(it.id);
  };
  const place = (studentId: string, key: string | null, from: string | null) => {
    const seats = { ...plan.seats };
    if (from) delete seats[from]; else { const old = seatOf.get(studentId); if (old) delete seats[old]; }
    if (key) { const there = seats[key]; if (there && from) seats[from] = there; seats[key] = studentId; }
    commit({ ...plan, seats }); setPick(null);
  };

  /** Drag a student (from the list or a seat) or a new piece of furniture from the toolbox. */
  const drag = (e: React.PointerEvent, d: Drag, text: string) => {
    if (!canEdit) return;
    e.preventDefault(); const x0 = e.clientX; const y0 = e.clientY; let moved = false;
    const move = (ev: PointerEvent) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; moved = true; setGhost({ x: ev.clientX, y: ev.clientY, text }); };
    const up = (ev: PointerEvent) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); setGhost(null);
      if (!moved) { // a tap
        if (d.kind === 'new') add(d.type, d.seats);
        else if (d.from) { setHl(d.id); } else setPick(pick === d.id ? null : d.id);
        return;
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (d.kind === 'student') {
        const seat = el?.closest('[data-seat]')?.getAttribute('data-seat');
        if (seat) place(d.id, seat, d.from); else if (el?.closest('[data-drop-list]') && d.from) place(d.id, null, d.from);
      } else if (el?.closest('svg') === svgRef.current && svgRef.current) {
        const s = svgRef.current; const p = s.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const r = p.matrixTransform(s.getScreenCTM()!.inverse());
        add(d.type, d.seats, [r.x, r.y]);
      }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };

  const save = async () => {
    setBusy('save');
    try { await api.put(`/seating/${data.id}`, { classId: data.classId, name: name.trim() || 'Seating plan', ...plan }); setDirty(false); qc.invalidateQueries({ queryKey: ['seating'] }); toast('Seating plan saved'); }
    catch (x: any) { toast(x.message, 'err'); } finally { setBusy(''); }
  };
  const copy = async () => {
    setBusy('copy');
    try { const r = await api.post<any>('/seating', { classId: data.classId, name: `${name} (copy)`, ...plan, main: false }); qc.invalidateQueries({ queryKey: ['seating'] }); toast('A copy was made — you can change it'); qc.setQueryData(['seatingPlan', r.id], r); location.hash = r.id; }
    catch (x: any) { toast(x.message, 'err'); } finally { setBusy(''); }
  };
  const print = () => {
    const s = svgRef.current?.cloneNode(true) as SVGSVGElement | undefined; if (!s) return;
    s.querySelectorAll('[data-ui]').forEach((n) => n.remove()); s.setAttribute('viewBox', `-2 -5 ${plan.room.w + 4} ${plan.room.h + 7}`);
    const list = roster.map((st) => ({ name: st.displayName, seated: seatOf.has(st.id) }));
    printSeatingPlan({ title: name, className: data.className, svg: s.outerHTML, students: list }, brand);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; if (t.closest('input,textarea,select,[contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (canEdit && dirty) save(); return; }
      if (!canEdit) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (e.key === 'Escape') { setSel(null); setPick(null); return; }
      if (!item) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(item.id); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(item); }
      else if (e.key.toLowerCase() === 'r') setItem({ rot: (item.rot + (e.shiftKey ? 345 : 15)) % 360 });
      else if (e.key.startsWith('Arrow')) { e.preventDefault(); const s = e.shiftKey ? 5 : 0.5; const [dx, dy] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key as 'ArrowLeft']!; setItem({ x: item.x + dx, y: item.y + dy }); }
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  useEffect(() => { const b = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', b); return () => removeEventListener('beforeunload', b); }, [dirty]);

  const unseated = roster.filter((s) => !seatOf.has(s.id) && s.displayName.toLowerCase().includes(find.toLowerCase()));
  const seatedList = roster.filter((s) => seatOf.has(s.id) && s.displayName.toLowerCase().includes(find.toLowerCase()));
  const close = () => { if (dirty && !confirm('Leave without saving your changes?')) return; onClose(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={close} className="text-sm text-slate-600 hover:text-slate-900">← Seating plans</button>
        <span className="text-slate-300">/</span>
        {canEdit ? <Input aria-label="Plan name" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} className="h-9 w-64 font-semibold" maxLength={80} />
          : <b className="text-slate-900">{name}</b>}
        <span className="text-sm text-slate-600">{data.className}{data.owner && !data.mine ? ` · by ${data.owner}` : ''}</span>
        {data.isMain && <Badge tone="PUBLISHED"><Star className="me-1 inline size-3" />Class plan</Badge>}
        <span className="flex-1" />
        {canEdit && <><Button size="sm" variant="ghost" disabled={!past.length} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 className="size-4" /></Button>
          <Button size="sm" variant="ghost" disabled={!future.length} onClick={redo} title="Redo (Ctrl+Y)" aria-label="Redo"><Redo2 className="size-4" /></Button></>}
        <Button size="sm" variant="secondary" onClick={print}><Printer className="size-4" />Print</Button>
        {!canEdit ? <Button size="sm" loading={busy === 'copy'} onClick={copy}><Copy className="size-4" />Make my own copy</Button>
          : <Button size="sm" loading={busy === 'save'} disabled={!dirty} onClick={save}><Save className="size-4" />{dirty ? 'Save' : 'Saved'}</Button>}
      </div>

      {canEdit && (
        <Card className="flex flex-wrap items-center gap-1.5 p-2" data-tour="seating-tools">
          <span className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Add · drag into the room</span>
          {PALETTE.map((p) => (
            <button key={p.label} type="button" onPointerDown={(e) => drag(e, { kind: 'new', type: p.type, seats: p.seats }, p.label)}
              className="flex touch-none items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:border-brand-400 hover:bg-brand-50">
              <Swatch type={p.type} />{p.label}</button>))}
          <span className="flex-1" />
          <Button size="sm" variant="secondary" onClick={() => setLayoutOpen(true)}><LayoutGrid className="size-4" />Ready-made layout</Button>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <div className="space-y-2">
          <Card className="overflow-hidden p-2" data-tour="seating-room">
            <PlanSvg plan={plan} students={students} edit={canEdit} selected={sel} onSelect={(id) => { setSel(id); if (id) setHl(null); }} onChange={live} onStart={start} onEnd={end}
              highlight={hl} pick={pick} onSeatTap={(k) => pick && place(pick, k, null)} svgRef={svgRef}
              onStudentDrag={(e, id, from) => drag(e, { kind: 'student', id, from }, students.get(id)?.displayName ?? '')} />
          </Card>
          <p className="text-xs text-slate-500">{canEdit
            ? 'Drag desks and tables to move them; the round handle turns, the square one resizes. Drag the dark corner to change the room. Keys: arrows move, R turns, Delete removes, Ctrl+D copies, Ctrl+Z undoes. The board is the front.'
            : 'You can look at this plan and print it. Make your own copy to change it.'}</p>
        </div>

        <div className="space-y-4">
          {canEdit && item ? (
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2"><Swatch type={item.type} /><b className="flex-1 text-slate-900">{KINDS[item.type].label}</b>
                <button onClick={() => setSel(null)} aria-label="Close" className="text-slate-500 hover:text-slate-800"><X className="size-4" /></button></div>
              <Field label="Name on the plan"><Input value={item.label ?? ''} maxLength={40} placeholder={hasSeats(item.type) ? 'e.g. Group A' : KINDS[item.type].label} onChange={(e) => setItem({ label: e.target.value || undefined })} /></Field>
              {hasSeats(item.type) && (
                <Field label="Seats"><div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" aria-label="One seat less" disabled={item.seats <= KINDS[item.type].seats![0]} onClick={() => setItem({ seats: item.seats - 1 }, true)}>−</Button>
                  <b className="w-6 text-center">{item.seats}</b>
                  <Button size="sm" variant="secondary" aria-label="One seat more" disabled={item.seats >= KINDS[item.type].seats![1]} onClick={() => setItem({ seats: item.seats + 1 }, true)}>+</Button>
                </div></Field>)}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Width (m)"><Input type="number" step={0.1} min={0.2} value={item.w / 10} onChange={(e) => { const w = Math.max(1, Number(e.target.value) * 10); setItem(item.type === 'round' || item.type === 'plant' ? { w, h: w } : { w }); }} /></Field>
                <Field label="Depth (m)"><Input type="number" step={0.1} min={0.1} value={item.h / 10} disabled={item.type === 'round' || item.type === 'plant'} onChange={(e) => setItem({ h: Math.max(1, Number(e.target.value) * 10) })} /></Field>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => setItem({ rot: (item.rot + 90) % 360 })}><RotateCw className="size-4" />Turn 90°</Button>
                <Button size="sm" variant="secondary" onClick={() => setItem({ rot: (item.rot + 45) % 360 })}>45°</Button>
                <Button size="sm" variant="secondary" onClick={() => duplicate(item)}><Copy className="size-4" />Copy</Button>
                {hasSeats(item.type) && <Button size="sm" variant="secondary" onClick={() => commit({ ...plan, seats: dropSeats(plan, item.id) })}><Eraser className="size-4" />Empty seats</Button>}
                <Button size="sm" variant="danger" onClick={() => remove(item.id)}><Trash2 className="size-4" />Remove</Button>
              </div>
            </Card>
          ) : canEdit && (
            <Card className="space-y-2 p-4 text-sm">
              <b className="text-slate-900">Room</b>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Width (m)"><Input type="number" step={0.5} min={2} max={30} value={plan.room.w / 10} onChange={(e) => commit({ ...plan, room: { ...plan.room, w: Math.max(20, Math.min(300, Number(e.target.value) * 10)) } })} /></Field>
                <Field label="Length (m)"><Input type="number" step={0.5} min={2} max={30} value={plan.room.h / 10} onChange={(e) => commit({ ...plan, room: { ...plan.room, h: Math.max(20, Math.min(300, Number(e.target.value) * 10)) } })} /></Field>
              </div>
              <p className="text-xs text-slate-500">Click a desk or table to change it.</p>
            </Card>
          )}

          <Card className="p-4" data-drop-list data-tour="seating-students">
            <div className="mb-2 flex items-center gap-2"><Users className="size-4 text-brand-600" /><b className="flex-1 text-slate-900">Students</b>
              <span className={cn('text-xs', seatOf.size === roster.length ? 'text-emerald-700' : 'text-slate-500')}>{seatOf.size} of {roster.length} seated · {seatCount} seats</span></div>
            {canEdit && <div className="mb-2 flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" title="Seat everyone without a seat, A to Z from the front" onClick={() => commit({ ...plan, seats: autoSeat(plan, roster, 'fill') })}><ArrowDownAZ className="size-4" />Fill A–Z</Button>
              <Button size="sm" variant="secondary" title="Seat everyone again in a random order" onClick={() => commit({ ...plan, seats: autoSeat(plan, roster, 'random') })}><Shuffle className="size-4" />Mix</Button>
              <Button size="sm" variant="ghost" disabled={!seatOf.size} onClick={() => commit({ ...plan, seats: {} })}><Eraser className="size-4" />Clear</Button>
            </div>}
            {roster.length > 8 && <div className="relative mb-2"><Search className="absolute start-2 top-2.5 size-4 text-slate-400" /><Input aria-label="Find a student" className="h-9 ps-8" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a student" /></div>}
            {!roster.length ? <p className="text-sm text-slate-500">No students in this class yet.</p> : <>
              {canEdit && seatCount < roster.length && <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{roster.length - seatCount} more seat{roster.length - seatCount === 1 ? '' : 's'} needed — add desks or seats.</p>}
              {pick && <p className="mb-2 rounded bg-emerald-50 px-2 py-1 text-xs text-emerald-800">Now tap a free seat for {students.get(pick)?.displayName}.</p>}
              {unseated.length > 0 && <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Without a seat ({unseated.length})</div>}
              <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto">{unseated.map((s) => (
                <button key={s.id} type="button" onPointerDown={(e) => drag(e, { kind: 'student', id: s.id, from: null }, s.displayName)}
                  className={cn('flex touch-none items-center gap-1.5 rounded-full border px-2 py-1 text-xs', pick === s.id ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white hover:border-brand-400', canEdit ? 'cursor-grab' : 'cursor-default')}>
                  <span className="grid size-5 place-items-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-800">{initials(s.displayName)}</span>{s.displayName}</button>))}</div>
              {seatedList.length > 0 && <>
                <div className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Seated ({seatedList.length})</div>
                <div className="flex max-h-48 flex-wrap gap-1 overflow-y-auto">{seatedList.map((s) => (
                  <button key={s.id} type="button" onClick={() => setHl(hl === s.id ? null : s.id)} className={cn('rounded-full px-2 py-0.5 text-xs', hl === s.id ? 'bg-yellow-200 text-yellow-900' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>{s.displayName}</button>))}</div>
                <p className="mt-2 text-xs text-slate-500">{canEdit ? 'Drag a name onto a seat (or tap the name, then the seat). Drag a seated student to another seat to swap, or back here to free the seat.' : 'Tap a name to find the seat.'}</p></>}
            </>}
          </Card>
        </div>
      </div>
      {ghost && <div className="pointer-events-none fixed z-[70] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white shadow-lg" style={{ left: ghost.x, top: ghost.y }}>{ghost.text}</div>}
      {layoutOpen && <LayoutDialog count={roster.length} room={plan.room} onClose={() => setLayoutOpen(false)} onPick={(l) => { const r = layout(l, roster.length, plan.room); commit({ room: r.room, items: r.items, seats: {} }); setSel(null); setLayoutOpen(false); }} />}
    </div>
  );
}

function Swatch({ type }: { type: ItemType }) {
  const k = KINDS[type];
  return <span className={cn('inline-block size-3.5 shrink-0 border', type === 'round' || type === 'plant' ? 'rounded-full' : 'rounded-sm')} style={{ background: k.fill === 'transparent' ? '#fff' : k.fill, borderColor: k.stroke }} />;
}

function LayoutDialog({ count, room, onClose, onPick, title = 'Ready-made layout', note = 'This replaces the desks and tables in the room, and empties the seats.' }: {
  count: number; room: Room; onClose: () => void; onPick: (id: string) => void; title?: string; note?: string;
}) {
  return (
    <Dialog open onOpenChange={onClose} wide title={title} description={`${note} Made for ${count || 'your'} student${count === 1 ? '' : 's'}; you can change everything after.`}>
      <LayoutChoices count={count} room={room} onPick={onPick} />
    </Dialog>
  );
}
function LayoutChoices({ count, room, onPick, value }: { count: number; room: Room; onPick: (id: string) => void; value?: string }) {
  const none = useMemo(() => new Map<string, Student>(), []);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{LAYOUTS.map((l) => { const p = layout(l.id, count, room); return (
      <button key={l.id} type="button" onClick={() => onPick(l.id)} className={cn('rounded-xl border p-2 text-left hover:border-brand-500 hover:bg-brand-50/40', value === l.id ? 'border-brand-500 ring-2 ring-brand-200' : 'border-slate-200')}>
        <PlanSvg plan={{ ...p, seats: {} }} students={none} compact />
        <div className="mt-1 text-sm font-semibold text-slate-900">{l.name}</div><div className="text-xs text-slate-600">{l.text} · {allSeats(p.items).length} seats</div>
      </button>); })}</div>
  );
}

// ======================================================================== the list page
/** Seating plans of a class: a teacher's own plans and the class plan; the class teacher and the school admin see them all. */
export function SeatingPage({ admin }: { admin?: boolean }) {
  const classesQ = useQuery<any[]>({ queryKey: ['classes', admin ? 'school-seating' : 'mine'], queryFn: () => (admin ? api.get('/seating/overview') : api.get('/classes?mine=true')) });
  const [classId, setClassId] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => { const c = new URLSearchParams(location.search).get('class'); if (c) setClassId(c); }, []);
  useEffect(() => { const h = () => setOpen(location.hash.slice(1) || null); h(); addEventListener('hashchange', h); return () => removeEventListener('hashchange', h); }, []);
  const go = (id: string | null) => { if (id) location.hash = id; else history.pushState(null, '', location.pathname + location.search); setOpen(id); };
  const classes = classesQ.data ?? [];
  const cid = classId || classes[0]?.id || '';
  const plans = useQuery({ queryKey: ['seating', cid], enabled: !!cid && !open, queryFn: () => api.get<any>(`/seating?classId=${cid}`) });
  const qc = useQueryClient(); const toast = useToast();
  if (open) return <SeatingEditor planId={open} onClose={() => { go(null); qc.invalidateQueries({ queryKey: ['seating'] }); }} />;
  const cls = classes.find((c) => c.id === cid);
  const main = async (id: string, on: boolean) => { try { await api.post(`/seating/${id}/main`, { on }); qc.invalidateQueries({ queryKey: ['seating'] }); toast(on ? 'This is now the class’s seating plan — students can see their seat' : 'No longer the class plan'); } catch (x: any) { toast(x.message, 'err'); } };
  const del = async (id: string) => { if (!confirm('Delete this seating plan?')) return; try { await api.del(`/seating/${id}`); qc.invalidateQueries({ queryKey: ['seating'] }); } catch (x: any) { toast(x.message, 'err'); } };
  return (
    <div className="space-y-6">
      <PageHeader title="Seating plans" sub={admin ? 'See every class’s seating plan and who the class teacher is. You can change any plan.' : 'Draw your classroom, put desks and tables where they are, and drag your students onto their seats.'} />
      {admin && classes.length > 0 && (
        <Card className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b border-slate-100 text-left text-xs text-slate-500"><tr><th className="px-4 py-2">Class</th><th className="px-4 py-2">Class teacher</th><th className="px-4 py-2">Students</th><th className="px-4 py-2">Class seating plan</th><th className="px-4 py-2" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{classes.map((c) => (
            <tr key={c.id} className={cn(c.id === cid && 'bg-brand-50/50')}><td className="px-4 py-2 font-medium">{clsName(c)}</td><td className="px-4 py-2">{c.classTeacher ?? <span className="text-amber-700">not chosen</span>}</td>
              <td className="px-4 py-2">{c.students}</td><td className="px-4 py-2">{c.main ? <>{c.main.name} <span className="text-xs text-slate-500">· {c.main.seated}/{c.students} seated{c.main.owner ? ` · ${c.main.owner}` : ''}</span></> : <span className="text-slate-500">{c.plans ? `${c.plans} plan${c.plans === 1 ? '' : 's'}, none chosen` : 'none yet'}</span>}</td>
              <td className="px-4 py-2 text-right">{c.main && <Button size="sm" variant="secondary" onClick={() => go(c.main.id)}>Open</Button>} <Button size="sm" variant="ghost" onClick={() => setClassId(c.id)}>All plans</Button></td></tr>))}</tbody></table></Card>
      )}
      {classesQ.error ? <ErrorBox error={classesQ.error} /> : !classesQ.data ? <PageLoader /> : !classes.length ? <EmptyState icon={<Users className="size-10" />} title="No classes yet" /> : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Class"><Select value={cid} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{clsName(c)}{!admin && c.isClassTeacher ? ' (class teacher)' : ''}</option>)}</Select></Field>
            <p className="flex-1 text-sm text-slate-600">{!plans.data ? '' : plans.data.manager ? (admin ? 'You see every teacher’s plans of this class and choose the class plan (★), the one the students see.' : 'You are the class teacher: you see every teacher’s plans of this class and choose the class plan (★), the one the students see.') : 'Your plans are saved in your account. The class plan (★) is the one the students see.'}</p>
            <Button onClick={() => setCreating(true)} disabled={!cid}><Plus className="size-4" />New seating plan</Button>
          </div>
          {plans.error ? <ErrorBox error={plans.error} /> : !plans.data ? <PageLoader /> : !plans.data.plans.length ? (
            <Card className="p-8 text-center"><p className="text-sm text-slate-600">No seating plan for {cls ? clsName(cls) : 'this class'} yet.</p>
              <Button className="mt-3" onClick={() => setCreating(true)}><Plus className="size-4" />Make the first one</Button></Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{plans.data.plans.map((p: any) => (
              <Card key={p.id} className="flex flex-col gap-2 p-4">
                <div className="flex items-start gap-2"><b className="flex-1 text-slate-900">{p.name}</b>{p.isMain && <Badge tone="PUBLISHED"><Star className="me-1 inline size-3" />Class plan</Badge>}</div>
                <div className="text-xs text-slate-600">{p.mine ? 'Yours' : p.owner ?? '—'} · {p.seated} seated · changed {new Date(p.updatedAt).toLocaleDateString()}</div>
                <span className="flex-1" />
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" onClick={() => go(p.id)}>Open</Button>
                  {plans.data.canSetMain && <Button size="sm" variant="secondary" onClick={() => main(p.id, !p.isMain)}><Star className="size-4" />{p.isMain ? 'Not the class plan' : 'Make it the class plan'}</Button>}
                  {(p.mine || plans.data.manager) && <Button size="sm" variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => del(p.id)}><Trash2 className="size-4" /></Button>}
                </div>
              </Card>))}</div>
          )}
        </>
      )}
      {creating && cid && <NewPlan classId={cid} onClose={() => setCreating(false)} onMade={(id) => { setCreating(false); go(id); }} />}
    </div>
  );
}

function NewPlan({ classId, onClose, onMade }: { classId: string; onClose: () => void; onMade: (id: string) => void }) {
  const cls = useQuery({ queryKey: ['class', classId], queryFn: () => api.get<any>(`/classes/${classId}`) });
  const [name, setName] = useState('Our classroom'); const [pick, setPick] = useState('pairs'); const [busy, setBusy] = useState(false); const [seat, setSeat] = useState(true);
  const toast = useToast();
  const count = cls.data?.roster?.length ?? 0;
  const make = async () => {
    setBusy(true);
    try {
      const l = layout(pick, count); const plan = { ...l, seats: {} as Record<string, string> };
      if (seat) plan.seats = autoSeat(plan, cls.data.roster, 'az');
      const r = await api.post<any>('/seating', { classId, name: name.trim() || 'Seating plan', ...plan });
      onMade(r.id);
    } catch (x: any) { toast(x.message, 'err'); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose} wide title="New seating plan" description="Start from a ready-made classroom, then move things to match your room.">
      {!cls.data ? <PageLoader /> : (
        <div className="space-y-4">
          <Field label="Name"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
          <LayoutChoices count={count} room={{ w: 80, h: 60 }} value={pick} onPick={setPick} />
          {count > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={seat} onChange={(e) => setSeat(e.target.checked)} />Seat the {count} students A to Z (you can move them after)</label>}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={make}>Make the plan</Button></div>
        </div>
      )}
    </Dialog>
  );
}

/** A student's seat in the class plan. */
export function MySeat() {
  const q = useQuery({ queryKey: ['mySeat'], queryFn: () => api.get<any>('/seating/mine') });
  const students = useMemo(() => new Map<string, Student>((q.data?.roster ?? []).map((s: Student) => [s.id, s])), [q.data]);
  if (!q.data) return null;
  const mine = Object.entries(q.data.seats as Record<string, string>).find(([, v]) => v === q.data.me);
  return (
    <section><h2 className="mb-4 text-2xl font-black text-slate-800">🪑 My seat</h2>
      <div className="rounded-[2rem] bg-white p-5 shadow-sm">
        <p className="mb-2 font-semibold text-slate-600">{mine ? 'Your seat is the yellow one. The board is at the front.' : 'You do not have a seat on the class plan yet.'} · {q.data.className}</p>
        <div className="mx-auto max-w-3xl"><PlanSvg plan={{ room: q.data.room, items: q.data.items, seats: q.data.seats }} students={students} highlight={q.data.me} /></div>
      </div>
    </section>
  );
}
