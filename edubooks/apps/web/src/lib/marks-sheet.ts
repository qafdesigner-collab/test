'use client';
import { makeXlsx, downloadBlob } from '@/lib/xlsx-write';

/** One class's students and one or more exams: the printed / Excel marks sheet. */
export interface MarksSheetData {
  classId: string; term: string | null; school?: string; className?: string; classSection?: string; academicYear?: string;
  students: { id: string; displayName: string; username: string }[];
  exams: { id: string; title: string; term?: string; subject?: string | null; examDate?: string | null; total: number; status: string; mode: string }[];
  marks: { examId: string; studentId: string; marks: number | null; absent: boolean }[];
}
/** A cell: '' (no marks), 'A' (absent) or a number as text. */
export type Cells = Record<string, string>;
export const cellKey = (examId: string, studentId: string) => `${examId}|${studentId}`;

export const cellsOf = (d: MarksSheetData): Cells =>
  Object.fromEntries(d.marks.map((m) => [cellKey(m.examId, m.studentId), m.absent ? 'A' : m.marks === null ? '' : String(m.marks)]));

/** '' / 'A' / a number not above the total. Returns an error message, or null when fine. */
export function cellError(v: string, total: number) {
  const s = v.trim();
  if (!s || /^(a|ab|abs|absent)$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return 'not a mark';
  if (n > total) return `more than ${total}`;
  return null;
}
export const normCell = (v: string) => { const s = v.trim(); return /^(a|ab|abs|absent)$/i.test(s) ? 'A' : s === '' ? '' : String(Number(s)); };

export const examHeading = (e: { title: string; total: number }) => `${e.title} (out of ${e.total})`;
export const sheetName = (d: MarksSheetData) => [d.className, d.classSection].filter(Boolean).join(' ') + (d.term ? ` - ${d.term}` : d.exams.length === 1 ? ` - ${d.exams[0].title}` : '');

/** Excel: one row per student, one column per exam (marks already entered are filled in). */
export function downloadMarksXlsx(d: MarksSheetData) {
  const cells = cellsOf(d);
  const head = ['No', 'Student', 'Login', ...d.exams.map(examHeading)];
  const rows = d.students.map((s, i) => [i + 1, s.displayName, s.username, ...d.exams.map((e) => { const v = cells[cellKey(e.id, s.id)] ?? ''; return v === '' || v === 'A' ? v : Number(v); })]);
  const help = [
    ['How to fill this sheet'],
    ['Type each student\'s marks under the exam. Type A when the student was absent. Leave a cell empty to keep it as it is.'],
    ['Do not change the Login column or the exam headings: they tell the app which student and which exam each mark is for.'],
    ['Then upload the file on the Exams page (Marks sheet → Upload Excel).'],
    [''],
    ['Exam heading', 'Exam key (do not change)', 'Out of'],
    ...d.exams.map((e) => [examHeading(e), e.id, e.total]),
  ];
  const blob = makeXlsx([
    { name: 'Marks', rows: [head, ...rows], widths: [6, 30, 18, ...d.exams.map((e) => Math.min(40, Math.max(14, examHeading(e).length + 2)))] },
    { name: 'Read me', rows: help, widths: [60, 40, 10] },
  ]);
  downloadBlob(blob, `${sheetName(d).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Marks'} - marks sheet.xlsx`);
}

export interface ReadResult { cells: Cells; changed: number; filled: number; errors: string[]; unknownStudents: string[]; unknownExams: string[] }

/** Reads a filled marks sheet (.xlsx) against the class and exams on screen. Empty cells change nothing. */
export async function readMarksXlsx(file: File, d: MarksSheetData, current: Cells): Promise<ReadResult> {
  const readXlsx = (await import('read-excel-file/browser')).default;
  const sheets = (await readXlsx(file)) as unknown as { sheet: string; data: unknown[][] }[];
  const str = (c: unknown) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim();
  const marks = sheets.find((s) => s.data.some((r) => r.some((c) => /^login$/i.test(str(c))))) ?? sheets[0];
  if (!marks) throw new Error('The file has no sheets');
  const hr = marks.data.findIndex((r) => r.some((c) => /^login$/i.test(str(c))));
  if (hr < 0) throw new Error('No “Login” column found. Download the marks sheet from the app and fill that one in.');
  const head = marks.data[hr].map(str);
  const loginCol = head.findIndex((h) => /^login$/i.test(h)); const nameCol = head.findIndex((h) => /^(student|name)$/i.test(h));
  // exam keys from the "Read me" sheet; else match by heading or title
  const keys = new Map<string, string>();
  for (const s of sheets) for (const r of s.data) { const k = str(r[1]); if (/^[0-9a-f-]{36}$/i.test(k)) keys.set(str(r[0]).toLowerCase(), k); }
  const ids = new Set(d.exams.map((e) => e.id));
  const byTitle = new Map(d.exams.map((e) => [e.title.trim().toLowerCase(), e.id]));
  const unknownExams: string[] = []; const cols: [number, string][] = [];
  head.forEach((h, i) => {
    if (i === loginCol || i === nameCol || !h || /^(no|#|sr\.?|s\.? ?no\.?)$/i.test(h)) return;
    const k = keys.get(h.toLowerCase()); const t = byTitle.get(h.replace(/\s*\(out of [\d.]+\)\s*$/i, '').trim().toLowerCase());
    const id = k && ids.has(k) ? k : t;
    if (id) cols.push([i, id]); else unknownExams.push(h);
  });
  if (!cols.length) throw new Error('None of the exam columns match the exams shown here. Download the sheet again for this class and term.');
  const byLogin = new Map(d.students.map((s) => [s.username.toLowerCase(), s.id]));
  const byName = new Map(d.students.map((s) => [s.displayName.trim().toLowerCase(), s.id]));
  const totals = new Map(d.exams.map((e) => [e.id, e.total]));
  const cells: Cells = { ...current }; const errors: string[] = []; const unknownStudents: string[] = [];
  let changed = 0; let filled = 0;
  marks.data.slice(hr + 1).forEach((r, k) => {
    const login = str(r[loginCol]).toLowerCase(); const name = nameCol >= 0 ? str(r[nameCol]) : '';
    if (!login && !name) return;
    const sid = byLogin.get(login) ?? byName.get(name.toLowerCase());
    if (!sid) { unknownStudents.push(name || login); return; }
    for (const [ci, eid] of cols) {
      const raw = str(r[ci]); if (!raw) continue;
      const total = totals.get(eid)!; const err = cellError(raw, total);
      if (err) { errors.push(`Row ${hr + k + 2}, ${name || login}: “${raw}” is ${err}`); continue; }
      const v = normCell(raw); const key = cellKey(eid, sid); filled++;
      if ((cells[key] ?? '') !== v) { cells[key] = v; changed++; }
    }
  });
  return { cells, changed, filled, errors, unknownStudents, unknownExams };
}

/** What to send to PUT /exams/sheet: only the cells that differ from what is saved. */
export function changesOf(d: MarksSheetData, cells: Cells) {
  const saved = cellsOf(d); const out: { examId: string; studentId: string; marks: number | null; absent: boolean }[] = [];
  for (const e of d.exams) for (const s of d.students) {
    const k = cellKey(e.id, s.id); const now = cells[k] ?? ''; if (now === (saved[k] ?? '')) continue;
    out.push({ examId: e.id, studentId: s.id, marks: now === '' || now === 'A' ? null : Number(now), absent: now === 'A' });
  }
  return out;
}
