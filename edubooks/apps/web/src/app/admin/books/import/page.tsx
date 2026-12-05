'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Info, Library, UploadCloud, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Badge, Button, Card, ErrorBox, Spinner, cn } from '@/components/ui';
import { PART_COLUMNS, readBooks, readIndex, type BookRow, type IndexRow } from '@/lib/bulk-books';
import { downloadBlob, makeXlsx } from '@/lib/xlsx-write';

type Result = { dryRun: boolean; errors: number; issues: { sheet: string; row: number; level: 'error' | 'warning'; message: string }[];
  summary: { newBooks: number; existingBooks: number; parts: number; units: number; lessons: number; newGrades: string[]; newSubjects: string[]; created?: { books: number; parts: number; units: number; lessons: number } };
  books: { row: number; title: string; grade: string; subject: string; curriculum: string; status: 'new' | 'exists' | 'error'; parts: string[] }[] };

/** Books → many books with their parts (and units and lessons) from one Excel file. Files are uploaded later. */
export default function BulkBooksPage() {
  const [file, setFile] = useState<string>(''); const [fileErr, setFileErr] = useState<string | null>(null);
  const [data, setData] = useState<{ books: BookRow[]; index: IndexRow[] } | null>(null);
  const [check, setCheck] = useState<Result | null>(null); const [done, setDone] = useState<Result | null>(null);
  const grades = useQuery({ queryKey: ['grades'], queryFn: () => api.get<any[]>('/catalog/grades') });
  const dry = useAction((d: { books: BookRow[]; index: IndexRow[] }) => api.post<Result>('/publishing/bulk/books?dryRun=1', d), { after: setCheck });
  const run = useAction(() => api.post<Result>('/publishing/bulk/books', data!), {
    ok: (r) => `${r.summary.created?.books ?? 0} book(s) and ${r.summary.created?.parts ?? 0} part(s) created`, keys: ['packages', 'grades', 'subjects', 'waitingParts'],
    after: (r) => { setDone(r); setCheck(null); setData(null); setFile(''); },
  });

  const template = () => {
    const g = grades.data ?? []; const ex = g[0]; const ex2 = g[1] ?? g[0];
    const cur = ex?.curriculumCode ?? 'BR'; const gr = ex?.name ?? 'KG 1'; const gr2 = ex2?.name ?? 'KG 2';
    downloadBlob(makeXlsx([
      { name: 'Books', widths: [28, 14, 12, 16, 16, 9, 12, 14, ...PART_COLUMNS.map(() => 14), 36],
        rows: [
          ['Book name', 'Curriculum', 'Grade', 'Subject', 'Edition', 'Year', 'Cover colour', 'Student Book parts', ...PART_COLUMNS.map((p) => p.label), 'Description'],
          ['English Explorers', cur, gr, 'English', '2026 Edition', 2026, '#f97316', 3, ...PART_COLUMNS.map((p) => (['HOMEWORK_BOOK', 'WORKBOOK', 'TEACHER_GUIDE', 'FLASHCARDS'].includes(p.type) ? 'Yes' : '')), 'Phonics, reading and writing'],
          ['Maths Adventures', cur, gr2, 'Mathematics', '2026 Edition', 2026, '#0ea5e9', 2, ...PART_COLUMNS.map((p) => (['WORKBOOK', 'TEACHER_GUIDE', 'POSTERS'].includes(p.type) ? 'Yes' : '')), ''],
        ] },
      { name: 'Units and lessons', widths: [28, 12, 22, 9, 26, 10, 26, 10, 10],
        rows: [
          ['Book', 'Grade', 'Part', 'Unit no', 'Unit', 'Lesson no', 'Lesson', 'Page from', 'Page to'],
          ['English Explorers', gr, 'Student Book Part 1', 1, 'All about me', 1, 'My name', 2, 5],
          ['', '', '', '', '', 2, 'My family', 6, 9],
          ['', '', '', 2, 'My school', 1, 'In the classroom', 10, 13],
          ['English Explorers', gr, 'Workbook', 1, 'Practice 1', '', '', '', ''],
          ['Maths Adventures', gr2, 'Student Book Part 1', 1, 'Numbers 1 to 10', 1, 'Counting', 2, 4],
        ] },
      { name: 'Help', widths: [110], rows: [
        ['How to fill this file'],
        ['Books sheet — one row per book. Book name, Grade and Subject are needed.'],
        ['Curriculum: the code or name from Curricula & Grades. Fill it in when the same grade name is in several curricula, or to add a new grade.'],
        ['Grade: must match a grade name. A new grade is added only when the Curriculum column is filled in. A new subject is added by itself.'],
        ['Student Book parts: how many Student Book parts (0 to 6). 1 = one part called “Student Book”; 3 = “Student Book Part 1, 2, 3”.'],
        [`Part columns (${PART_COLUMNS.map((p) => p.label).join(', ')}): write Yes for the parts the book has. Leave empty for No.`],
        ['Edition and Year are optional (standard: “<this year> Edition”). Cover colour like #f97316 is optional.'],
        ['Units and lessons sheet (optional) — one row per lesson (or per unit). Part is like “Student Book Part 1”, “SB1”, “Workbook” or “Flashcards”.'],
        ['On that sheet an empty Book, Grade, Part or Unit cell means “the same as the row above”, so you only type them once.'],
        ['Upload the same file again later to add new books or parts: books that already exist are kept, only what is missing is added.'],
        ['After the import, open “Waiting for files” to upload the PDFs part by part, or drop many PDFs at once — named like “English Explorers - Student Book Part 1.pdf”.'],
      ] },
    ]), 'books-template.xlsx');
  };

  const load = async (f?: File) => {
    if (!f) return; setFileErr(null); setCheck(null); setDone(null); setData(null); setFile(f.name);
    try {
      let books: BookRow[]; let index: IndexRow[] = [];
      if (/\.xlsx$/i.test(f.name)) {
        const readXlsx = (await import('read-excel-file/browser')).default;
        const sheets = (await readXlsx(f)) as unknown as { sheet: string; data: unknown[][] }[];
        const str = (d: unknown[][]) => d.map((r) => r.map((c) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
        const bookSheet = sheets.find((s) => /^books?$/i.test(s.sheet.trim())) ?? sheets[0];
        books = readBooks(str(bookSheet.data));
        const idxSheet = sheets.find((s) => /unit|lesson|index|contents/i.test(s.sheet)) ?? sheets.find((s) => s !== bookSheet && /unit/i.test(String(s.data[0]?.join(' '))));
        if (idxSheet) index = readIndex(str(idxSheet.data));
      } else if (/\.(csv|txt)$/i.test(f.name)) {
        const { readFile } = await import('@/components/student-import');
        books = readBooks(await readFile(f));
      } else throw new Error('Choose the Excel file (.xlsx) made from the template, or a CSV file.');
      if (!books.length) throw new Error('No books found on the Books sheet.');
      if (books.length > 500) throw new Error('At most 500 books per file. Split the file.');
      setData({ books, index }); dry.mutate({ books, index });
    } catch (e: any) { setFileErr(e.message); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><Link href="/admin/books" className="text-sm text-slate-600 hover:text-slate-900">← Book packages</Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Bulk books from Excel</h1>
          <p className="text-sm text-slate-500">Make many books at once — names, grades, subjects, parts (Student Book, Workbook, Flashcards…) and, if you like, units and lessons. Upload the files later.</p></div>
        <Link href="/admin/books/waiting" className="inline-flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"><UploadCloud className="size-4" />Waiting for files</Link>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Step n={1} title="Download the template" text="An Excel file with a Books sheet, a Units and lessons sheet, and help. Your own grades are already in the examples.">
          <Button variant="secondary" onClick={template} disabled={grades.isLoading}><Download className="size-4" />Download template</Button></Step>
        <Step n={2} title="Fill it in" text="One row per book. Write Yes under the parts each book has. Units and lessons are optional — you can also make them later with “Make the index”." />
        <Step n={3} title="Upload and check" text="Nothing is saved until you press Create. Fix any red rows in Excel and upload again.">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-within:ring-2 focus-within:ring-brand-300">
            <FileUp className="size-4" />Choose Excel file
            <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ''; }} />
          </label></Step>
      </div>

      {file && <div className="flex items-center gap-2 text-sm text-slate-600"><FileSpreadsheet className="size-4 text-emerald-600" />{file}{dry.isPending && <Spinner />}</div>}
      {fileErr && <ErrorBox error={new Error(fileErr)} />}
      {check && <CheckView r={check} onCreate={() => run.mutate()} creating={run.isPending} />}
      {done && <Card className="space-y-3 border-emerald-200 bg-emerald-50 p-5">
        <div className="flex items-center gap-2 text-lg font-semibold text-emerald-900"><CheckCircle2 className="size-5" />Done!</div>
        <p className="text-sm text-emerald-900">{done.summary.created!.books} new book(s), {done.summary.created!.parts} part(s), {done.summary.created!.units} unit(s) and {done.summary.created!.lessons} lesson(s) were made. The books are drafts — schools see them after you upload the files and publish.</p>
        <div className="flex flex-wrap gap-2"><Link href="/admin/books/waiting" className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"><UploadCloud className="size-4" />Upload the files now</Link>
          <Link href="/admin/books" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200 hover:bg-emerald-100"><Library className="size-4" />See the books</Link></div>
      </Card>}
    </div>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children?: React.ReactNode }) {
  return <Card className="flex flex-col gap-3 p-5"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{n}</span><b className="text-slate-900">{title}</b></div>
    <p className="flex-1 text-sm text-slate-600">{text}</p>{children && <div>{children}</div>}</Card>;
}

function CheckView({ r, onCreate, creating }: { r: Result; onCreate: () => void; creating: boolean }) {
  const s = r.summary; const [showAll, setShowAll] = useState(false);
  const errors = r.issues.filter((i) => i.level === 'error'); const warnings = r.issues.filter((i) => i.level === 'warning');
  const nothing = !s.newBooks && !s.parts && !s.units && !s.lessons;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[['📚', 'New books', s.newBooks], ['♻️', 'Already there', s.existingBooks], ['🧩', 'Parts to make', s.parts], ['📂', 'Units', s.units], ['📝', 'Lessons', s.lessons]].map(([e, l, v]) => (
          <Card key={l as string} className="p-4"><div className="text-2xl">{e}</div><div className="text-2xl font-bold text-slate-900">{v}</div><div className="text-sm text-slate-600">{l}</div></Card>))}
      </div>
      {(s.newGrades.length > 0 || s.newSubjects.length > 0) && <div className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200"><Info className="mt-0.5 size-4 shrink-0" />
        <span>{s.newGrades.length > 0 && <>New grade(s) will be added: <b>{s.newGrades.join(', ')}</b>. </>}{s.newSubjects.length > 0 && <>New subject(s) will be added: <b>{s.newSubjects.join(', ')}</b>.</>}</span></div>}
      {errors.length > 0 && <Card className="overflow-hidden border-red-200"><div className="flex items-center gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5 font-semibold text-red-800"><XCircle className="size-4" />{errors.length} problem(s) to fix in the file — nothing is saved until they are fixed</div>
        <IssueList items={errors} /></Card>}
      {warnings.length > 0 && <Card className="overflow-hidden border-amber-200"><div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2.5 font-semibold text-amber-900"><AlertTriangle className="size-4" />{warnings.length} note(s)</div>
        <IssueList items={warnings} /></Card>}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-2.5 font-semibold">Books in the file</div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">Row</th><th className="px-4 py-2">Book</th><th className="px-4 py-2">Grade</th><th className="px-4 py-2">Subject</th><th className="px-4 py-2">Parts</th><th className="px-4 py-2"></th></tr></thead>
          <tbody className="divide-y divide-slate-100">{(showAll ? r.books : r.books.slice(0, 50)).map((b) => (
            <tr key={b.row} className={cn(b.status === 'error' && 'bg-red-50/60')}><td className="px-4 py-2 text-slate-500">{b.row}</td><td className="px-4 py-2 font-medium text-slate-900">{b.title}</td>
              <td className="px-4 py-2">{b.grade}{b.curriculum && <span className="block text-xs text-slate-500">{b.curriculum}</span>}</td><td className="px-4 py-2">{b.subject}</td>
              <td className="px-4 py-2 text-xs text-slate-600">{b.parts.join(' · ')}</td>
              <td className="px-4 py-2 text-right">{b.status === 'new' ? <Badge tone="PUBLISHED">new</Badge> : b.status === 'exists' ? <Badge tone="info">already there</Badge> : <Badge tone="danger">fix</Badge>}</td></tr>))}</tbody></table></div>
        {r.books.length > 50 && !showAll && <button type="button" onClick={() => setShowAll(true)} className="w-full border-t border-slate-100 py-2 text-sm font-medium text-brand-700 hover:bg-slate-50">Show all {r.books.length}</button>}
      </Card>
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl bg-white/95 p-3 shadow-lg ring-1 ring-slate-200 backdrop-blur">
        <span className="me-auto text-sm text-slate-600">{errors.length ? 'Fix the red rows in Excel, save, and choose the file again.' : nothing ? 'Everything in this file is already there.' : 'All good. The books are made as drafts.'}</span>
        <Button onClick={onCreate} loading={creating} disabled={errors.length > 0 || nothing}><CheckCircle2 className="size-4" />Create {s.newBooks ? `${s.newBooks} book(s)` : `${s.parts} part(s)`}{s.units ? `, ${s.units} unit(s)` : ''}{s.lessons ? `, ${s.lessons} lesson(s)` : ''}</Button>
      </div>
    </div>
  );
}

function IssueList({ items }: { items: Result['issues'] }) {
  const [all, setAll] = useState(false); const show = all ? items : items.slice(0, 30);
  return <><ul className="divide-y divide-slate-100 text-sm">{show.map((i, k) => <li key={k} className="flex gap-3 px-4 py-2"><span className="w-40 shrink-0 text-slate-500">{i.sheet} · row {i.row}</span><span className="text-slate-800">{i.message}</span></li>)}</ul>
    {items.length > 30 && !all && <button type="button" onClick={() => setAll(true)} className="w-full border-t border-slate-100 py-2 text-sm font-medium text-brand-700 hover:bg-slate-50">Show all {items.length}</button>}</>;
}
