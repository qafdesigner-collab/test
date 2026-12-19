/** Seating plans: a room (1 unit = 10 cm) with desks, tables and other things, and which student sits on which seat. */
export type ItemType = 'desk' | 'rect' | 'round' | 'square' | 'teacher' | 'board' | 'door' | 'window' | 'cupboard' | 'shelf' | 'plant' | 'text';
export type Item = { id: string; type: ItemType; x: number; y: number; w: number; h: number; rot: number; seats: number; label?: string };
export type Room = { w: number; h: number };
export type Plan = { room: Room; items: Item[]; seats: Record<string, string> };
export type Student = { id: string; displayName: string; username?: string };

export const SEAT_W = 5.4; export const SEAT_H = 4;
const GAP = 2.7; // from a table's edge to the middle of its chair

export const KINDS: Record<ItemType, { label: string; seats?: [number, number, number]; w: number; h: number; fill: string; stroke: string }> = {
  desk: { label: 'Desk', seats: [1, 4, 2], w: 12, h: 4.5, fill: '#fde68a', stroke: '#b45309' },
  rect: { label: 'Long table', seats: [2, 12, 6], w: 20, h: 9, fill: '#fed7aa', stroke: '#c2410c' },
  square: { label: 'Square table', seats: [1, 8, 4], w: 10, h: 10, fill: '#fecaca', stroke: '#b91c1c' },
  round: { label: 'Round table', seats: [2, 10, 6], w: 12, h: 12, fill: '#bbf7d0', stroke: '#15803d' },
  teacher: { label: 'Teacher’s desk', w: 14, h: 7, fill: '#c7d2fe', stroke: '#4338ca' },
  board: { label: 'Board', w: 30, h: 2, fill: '#1e293b', stroke: '#0f172a' },
  door: { label: 'Door', w: 9, h: 1.5, fill: '#e7e5e4', stroke: '#78716c' },
  window: { label: 'Window', w: 14, h: 1.2, fill: '#bae6fd', stroke: '#0284c7' },
  cupboard: { label: 'Cupboard', w: 12, h: 5, fill: '#d6d3d1', stroke: '#57534e' },
  shelf: { label: 'Book shelf', w: 16, h: 4, fill: '#e9d5ff', stroke: '#7e22ce' },
  plant: { label: 'Plant', w: 4, h: 4, fill: '#86efac', stroke: '#166534' },
  text: { label: 'Label', w: 16, h: 4, fill: 'transparent', stroke: '#94a3b8' },
};
export const hasSeats = (t: ItemType) => !!KINDS[t].seats;

let n = 0;
export const newId = () => `i${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** A new item of a type, its size fitted to its seats. */
export function make(type: ItemType, x: number, y: number, seats?: number, rot = 0): Item {
  const k = KINDS[type]; const s = k.seats ? Math.min(k.seats[1], Math.max(k.seats[0], seats ?? k.seats[2])) : 0;
  const it: Item = { id: newId(), type, x, y, w: k.w, h: k.h, rot, seats: s };
  return fit(it);
}
/** Desks and tables grow with their seats. */
export function fit(it: Item): Item {
  if (it.type === 'desk') return { ...it, w: 6 * it.seats };
  if (it.type === 'rect') return { ...it, w: Math.max(12, Math.ceil(it.seats / 2) * 6.2 + 2) };
  if (it.type === 'round') { const d = Math.max(Math.min(it.w, it.h), it.seats <= 4 ? 9 : it.seats * 1.9); return { ...it, w: d, h: d }; }
  return it;
}

/** Where each chair is, in the item's own frame (from its middle, before turning). */
function localSeats(it: Item): [number, number][] {
  const { w, h, seats: s } = it; const out: [number, number][] = [];
  if (it.type === 'desk') { for (let i = 0; i < s; i++) out.push([-w / 2 + (w / s) * (i + 0.5), h / 2 + GAP]); }
  else if (it.type === 'rect') {
    const top = Math.ceil(s / 2); const bottom = s - top;
    for (let i = 0; i < top; i++) out.push([-w / 2 + (w / top) * (i + 0.5), -h / 2 - GAP]);
    for (let i = 0; i < bottom; i++) out.push([-w / 2 + (w / bottom) * (i + 0.5), h / 2 + GAP]);
  } else if (it.type === 'round') {
    const r = w / 2 + GAP;
    for (let i = 0; i < s; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / s; out.push([Math.cos(a) * r, Math.sin(a) * r]); }
  } else if (it.type === 'square') {
    const sides: [number, number, number, number][] = [[0, -1, 1, 0], [0, 1, 1, 0], [-1, 0, 0, 1], [1, 0, 0, 1]]; // normal x,y and along x,y
    const per = [0, 0, 0, 0]; for (let i = 0; i < s; i++) per[[0, 1, 2, 3][i % 4]]++;
    sides.forEach(([nx, ny, ax, ay], si) => { const m = per[si]; const len = nx ? h : w;
      for (let i = 0; i < m; i++) { const t = -len / 2 + (len / m) * (i + 0.5); out.push([nx * (w / 2 + GAP) + ax * t, ny * (h / 2 + GAP) + ay * t]); } });
  }
  return out;
}
const turn = ([x, y]: [number, number], deg: number): [number, number] => { const a = (deg * Math.PI) / 180; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };
export const centre = (it: Item): [number, number] => [it.x + it.w / 2, it.y + it.h / 2];
/** Every seat of an item, in the room. */
export function seatsOf(it: Item): { key: string; x: number; y: number }[] {
  const [cx, cy] = centre(it);
  return localSeats(it).map((p, i) => { const [x, y] = turn(p, it.rot); return { key: `${it.id}:${i}`, x: cx + x, y: cy + y }; });
}
export const allSeats = (items: Item[]) => items.flatMap(seatsOf);
/** Front (near the board) to back, then left to right. */
export const seatOrder = (items: Item[]) => allSeats(items).sort((a, b) => Math.round(a.y / 3) - Math.round(b.y / 3) || a.x - b.x);
export const rotate = turn;

export const firstName = (n: string) => { const f = n.trim().split(/\s+/)[0] ?? ''; return f.length > 9 ? `${f.slice(0, 8)}…` : f; };
/** Short names for seats: the first name, with the last name's first letter (or number) when two children share a first name. */
export function seatNames(list: Student[]): Map<string, string> {
  const first = (n: string) => n.trim().split(/\s+/)[0] ?? '';
  const count = new Map<string, number>(); list.forEach((s) => count.set(first(s.displayName), (count.get(first(s.displayName)) ?? 0) + 1));
  return new Map(list.map((s) => { const w = s.displayName.trim().split(/\s+/); const f = w[0] ?? ''; const last = w.length > 1 ? w[w.length - 1] : '';
    const short = (count.get(f) ?? 0) > 1 && last ? `${f.slice(0, 7)} ${/^\d+$/.test(last) ? last : `${last[0]}.`}` : f.length > 9 ? `${f.slice(0, 8)}…` : f; return [s.id, short]; }));
}
export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');

/** Seat everyone who has no seat yet (or everyone again), front to back. */
export function autoSeat(p: Plan, students: Student[], how: 'az' | 'random' | 'fill'): Record<string, string> {
  const order = seatOrder(p.items).map((s) => s.key);
  const seats: Record<string, string> = how === 'fill' ? { ...p.seats } : {};
  const seated = new Set(Object.values(seats));
  let list = students.filter((s) => !seated.has(s.id));
  if (how === 'random') list = [...list].sort(() => Math.random() - 0.5);
  else list = [...list].sort((a, b) => a.displayName.localeCompare(b.displayName));
  for (const k of order) { if (!list.length) break; if (!seats[k]) seats[k] = list.shift()!.id; }
  return seats;
}

// ---------------------------------------------------------------- ready-made layouts
export const LAYOUTS: { id: string; name: string; text: string }[] = [
  { id: 'pairs', name: 'Rows of pairs', text: 'Desks for two in rows, facing the board' },
  { id: 'rows', name: 'Single desks', text: 'One student per desk, apart (good for tests)' },
  { id: 'groups', name: 'Group tables', text: 'Tables of six for group work' },
  { id: 'round', name: 'Round tables', text: 'Round tables, everyone can see each other' },
  { id: 'u', name: 'U shape', text: 'Desks in a horseshoe, open to the board' },
  { id: 'empty', name: 'Empty room', text: 'Only the board, the door and your desk' },
];

/** Builds a layout for a number of students; the room grows if they do not fit. */
export function layout(id: string, count: number, room: Room = { w: 80, h: 60 }): { room: Room; items: Item[] } {
  const N = Math.max(count, 1); const W = Math.max(room.w, 50); const items: Item[] = [];
  const top = 14; // board, teacher's desk and a walkway at the front
  const front = () => [make('board', W / 2 - 15, 0.5), make('teacher', W - 22, 4), make('door', 2, 0, 0)];
  const grid = (type: ItemType, seats: number, cellW: number, cellH: number, offX = 0, offY = 0, rot = 0) => {
    const per = seats; const need = Math.ceil(N / per);
    const cols = Math.max(1, Math.floor((W - 6) / cellW)); const rows = Math.ceil(need / cols);
    const used = Math.min(cols, need) * cellW; const x0 = (W - used) / 2;
    for (let i = 0; i < need; i++) { const c = i % cols; const r = Math.floor(i / cols); const it = make(type, 0, 0, per, rot);
      it.x = Math.round((x0 + c * cellW + (cellW - it.w) / 2 + offX) * 2) / 2; it.y = Math.round((top + r * cellH + offY) * 2) / 2; items.push(it); }
    return top + rows * cellH + 4;
  };
  let H = room.h;
  if (id === 'pairs') H = grid('desk', 2, 17, 11);
  else if (id === 'rows') H = grid('desk', 1, 11, 11);
  else if (id === 'groups') H = grid('rect', 6, 28, 20, 0, 3);
  else if (id === 'round') H = grid('round', 6, 26, 25, 0, 6.5);
  else if (id === 'u') {
    const pairs = Math.ceil(N / 2); const left = Math.max(1, Math.ceil(pairs * 0.3)); const right = left; const back = Math.max(1, pairs - left - right);
    const span = Math.max(back * 13, 30); const x0 = (W - span) / 2; const len = Math.max(left, right) * 13; const y0 = top + 2;
    for (let i = 0; i < left; i++) { const d = make('desk', 0, 0, 2, 90); d.x = x0 - 6 - d.w / 2 + d.h / 2; d.y = y0 + i * 13 + 6.5 - d.h / 2; items.push(d); }
    for (let i = 0; i < right; i++) { const d = make('desk', 0, 0, 2, 270); d.x = x0 + span + 6 - d.w / 2 - d.h / 2; d.y = y0 + i * 13 + 6.5 - d.h / 2; items.push(d); }
    for (let i = 0; i < back; i++) { const d = make('desk', 0, 0, 2, 0); d.x = x0 + i * (span / back) + (span / back - d.w) / 2; d.y = y0 + len + 2; items.push(d); }
    H = y0 + len + 2 + 4.5 + 8;
  }
  items.unshift(...front());
  return { room: { w: W, h: Math.max(room.h, Math.ceil(H / 5) * 5) }, items };
}
