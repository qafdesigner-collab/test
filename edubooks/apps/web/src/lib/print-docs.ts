'use client';
import { palette, type Branding } from '@/lib/branding';
import { showPrintPreview } from '@/lib/print-preview';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** Letter grade bands used on report cards. */
export const GRADE_BANDS: [number, string, string][] = [[90, 'A*', 'Outstanding'], [80, 'A', 'Excellent'], [70, 'B', 'Very good'], [60, 'C', 'Good'], [50, 'D', 'Satisfactory'], [0, 'E', 'Needs support']];
export type Bands = [number, string, string][];
export const gradeFor = (p: number | null | undefined, bands: Bands = GRADE_BANDS) => (p === null || p === undefined ? null : bands.find(([min]) => p >= min) ?? bands[bands.length - 1]);
/** "A* 90%+ · A 80%+ … · E below 50%" */
export const bandsLegend = (bands: Bands) => bands.map(([m, g], i) => (i === bands.length - 1 ? `${g} below ${bands[i - 1]?.[0] ?? 0}%` : `${g} ${m}%+`)).join(' · ');

function openDoc(title: string, css: string, body: string, landscape = false) {
  showPrintPreview(title, `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:0} *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1e293b;background:#e2e8f0}
    .sheet{width:${landscape ? '297mm' : '210mm'};height:${landscape ? '210mm' : '297mm'};margin:8mm auto;background:#fff;position:relative;overflow:hidden;break-after:page}
    .sheet:last-child{break-after:auto}
    .bar{padding:10px;text-align:center} .bar button{font-size:16px;padding:8px 18px}
    @media print{body{background:#fff}.sheet{margin:0}.bar{display:none}}
    ${css}</style></head><body>${body}</body></html>`, { landscape });
  return true;
}

const brandHead = (b: Branding) => b.logoUrl ? `<img class="logo" src="${esc(location.origin + b.logoUrl)}" alt="">` : `<span class="logo-txt">📚</span>`;

export interface ReportOptions { term: string; comment?: string; comments?: Record<string, string>; nextTerm?: string; /** the school's grading system (highest first) */ bands?: Bands }

/** One A4 page per student: subjects with grades, skills, activity summary, comment and signatures. */
export function printReportCards(reports: any[], brand: Branding, o: ReportOptions & { company?: CompanyInfo }) {
  const p = palette(brand.primaryColor); const B = o.bands?.length ? o.bands : GRADE_BANDS;
  const css = `
    .sheet{padding:14mm 15mm;display:flex;flex-direction:column;gap:5mm;font-size:12.5px}
    .top{display:flex;align-items:center;gap:4mm;border-bottom:3px solid ${p[600]};padding-bottom:4mm}
    .logo{height:16mm;max-width:45mm;object-fit:contain} .logo-txt{font-size:34px}
    .top h1{margin:0;font-size:20px;color:${p[800]}} .top .sub{color:#475569;font-size:12px}
    .top .doc{margin-left:auto;text-align:right} .doc b{display:block;font-size:17px;color:${p[700]};letter-spacing:.04em;text-transform:uppercase}
    .who{display:grid;grid-template-columns:repeat(4,1fr);gap:2mm 5mm;background:${p[50]};border-radius:3mm;padding:3mm 4mm}
    .who div span{display:block;font-size:10px;color:#475569;text-transform:uppercase;letter-spacing:.05em} .who div b{font-size:13px}
    h2{font-size:13px;margin:0 0 2mm;color:${p[700]};text-transform:uppercase;letter-spacing:.05em}
    table{width:100%;border-collapse:collapse} th,td{border-bottom:1px solid #e2e8f0;padding:1.8mm 2mm;text-align:left} th{font-size:10.5px;color:#475569;text-transform:uppercase;background:#f8fafc}
    .meter{height:2.4mm;background:#e2e8f0;border-radius:2mm;overflow:hidden;width:40mm} .meter i{display:block;height:100%;background:${p[500]}}
    .grade{display:inline-block;min-width:9mm;text-align:center;font-weight:800;color:#fff;background:${p[600]};border-radius:1.5mm;padding:.4mm 1.5mm}
    .cols{display:grid;grid-template-columns:1.1fr .9fr;gap:6mm}
    .stars{color:#f59e0b;letter-spacing:1px}
    .tiles{display:grid;grid-template-columns:1fr 1fr;gap:2mm} .tile{border:1px solid #e2e8f0;border-radius:2mm;padding:2mm 3mm} .tile b{font-size:17px;color:${p[700]};display:block}
    .comment{border:1px solid #e2e8f0;border-radius:3mm;padding:3mm 4mm;min-height:24mm;white-space:pre-wrap;line-height:1.5}
    .sign{display:grid;grid-template-columns:repeat(3,1fr);gap:10mm;margin-top:auto;padding-top:10mm} .sign div{border-top:1px solid #94a3b8;padding-top:1.5mm;font-size:11px;color:#475569;text-align:center}
    .legend{font-size:10px;color:#475569} .muted{color:#64748b}`;
  const pages = reports.map((r) => {
    const evals = (r.evaluations ?? []).filter((e: any) => !o.term || !e.term || e.term === o.term);
    const latest = new Map<string, any>(); for (const e of evals) if (!latest.has(e.skill)) latest.set(e.skill, e);
    const work = r.work ?? []; const done = work.filter((w: any) => w.status).length;
    const s = r.summary ?? {}; const att = s.attendance as { status: string; n: number }[] | null;
    const attTotal = att?.reduce((n, a) => n + a.n, 0) ?? 0; const present = att?.filter((a) => ['PRESENT', 'LATE'].includes(a.status)).reduce((n, a) => n + a.n, 0) ?? 0;
    const subjects = (r.bySubject ?? []).filter((b: any) => b.percent !== null);
    const overall = subjects.length ? Math.round(subjects.reduce((n: number, b: any) => n + b.percent, 0) / subjects.length) : null;
    const cls = r.class ? [r.class.name, r.class.section].filter(Boolean).join(' — ') : '—';
    const comment = o.comments?.[r.student.id] ?? o.comment ?? '';
    return `<section class="sheet">
      <div class="top">${brandHead(brand)}<div><h1>${esc(r.school?.name ?? brand.name)}</h1><div class="sub">${r.school?.name && r.school.name !== brand.name ? esc(brand.name) : ''}${r.class?.academicYear ? `${r.school?.name && r.school.name !== brand.name ? ' · ' : ''}Academic year ${esc(r.class.academicYear)}` : ''}</div></div>
        <div class="doc"><b>Progress report</b>${esc(o.term)}</div></div>
      <div class="who"><div><span>Student</span><b>${esc(r.student.displayName)}</b></div><div><span>Class</span><b>${esc(cls)}</b></div>
        <div><span>Class teacher</span><b>${esc(r.class?.teachers ?? '—')}</b></div><div><span>Date</span><b>${today()}</b></div></div>
      <div><h2>Subjects</h2><table><tr><th>Subject</th><th>Score</th><th></th><th>Grade</th><th>Remark</th></tr>
        ${subjects.map((b: any) => { const g = gradeFor(b.percent, B)!; return `<tr><td><b>${esc(b.subject)}</b></td><td>${b.percent}%</td><td><div class="meter"><i style="width:${Math.min(100, b.percent)}%"></i></div></td><td><span class="grade">${g[1]}</span></td><td>${g[2]}</td></tr>`; }).join('')}
        ${subjects.length ? `<tr><td><b>Overall</b></td><td><b>${overall}%</b></td><td></td><td><span class="grade">${gradeFor(overall, B)![1]}</span></td><td>${gradeFor(overall, B)![2]}</td></tr>` : '<tr><td colspan="5" class="muted">No marked work yet.</td></tr>'}</table>
        <p class="legend">Grades: ${esc(bandsLegend(B))}. Scores come from marked homework and tests.</p></div>
      ${(() => { const ex = (r.exams ?? []).filter((x: any) => !o.term || !x.term || x.term === o.term); return ex.length ? `<div><h2>Exam results</h2><table><tr><th>Exam</th><th>Subject</th><th>Marks</th><th>%</th><th>Grade</th></tr>
        ${ex.map((x: any) => { const pc = x.absent || x.marks === null || !x.total ? null : Math.round((x.marks / x.total) * 100); const g = x.grade ? [0, x.grade, ''] : gradeFor(pc, B);
          return `<tr><td><b>${esc(x.title)}</b>${x.remarks ? `<br><span class="muted">${esc(x.remarks)}</span>` : ''}</td><td>${esc(x.subject ?? '')}</td><td>${x.absent ? 'Absent' : `${x.marks} / ${x.total}`}</td><td>${pc === null ? '—' : pc + '%'}</td><td>${g ? `<span class="grade">${esc(g[1])}</span>` : '—'}</td></tr>`; }).join('')}</table></div>` : ''; })()}
      ${(() => { const rs = (r.results ?? []).filter((x: any) => !o.term || !x.term || x.term === o.term); return rs.length ? `<div><h2>Results</h2><table><tr><th>Result</th><th>Made of</th><th>%</th><th>Grade</th></tr>
        ${rs.map((x: any) => `<tr><td><b>${esc(x.name)}</b></td><td class="muted">${(x.parts ?? []).map((q: any) => `${esc(q.label)} ${q.percent === null ? '—' : q.percent + '%'}`).join(' · ')}</td><td><b>${x.percent === null ? '—' : x.percent + '%'}</b></td><td>${x.grade ? `<span class="grade">${esc(x.grade)}</span> ${esc(x.label ?? '')}` : '—'}</td></tr>`).join('')}</table></div>` : ''; })()}
      <div class="cols">
        <div><h2>Skills</h2><table><tr><th>Skill</th><th>Rating</th><th>Teacher's note</th></tr>
          ${[...latest.values()].map((e) => `<tr><td><b>${esc(e.skill)}</b>${e.subject ? `<br><span class="muted">${esc(e.subject)}</span>` : ''}</td><td class="stars">${'★'.repeat(e.rating)}${'☆'.repeat(5 - e.rating)}</td><td>${esc(e.remarks)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No skill ratings for this term.</td></tr>'}</table></div>
        <div><h2>Learning at a glance</h2><div class="tiles">
          <div class="tile"><b>${done} / ${work.length}</b>homework handed in</div>
          <div class="tile"><b>${attTotal ? Math.round((present / attTotal) * 100) + '%' : '—'}</b>attendance${attTotal ? ` (${present} of ${attTotal} days)` : ''}</div>
          <div class="tile"><b>${s.pagesRead ?? 0}</b>book pages read</div>
          <div class="tile"><b>${s.stars ?? 0} ★</b>stars · ${s.badges ?? 0} badge(s)</div></div></div>
      </div>
      <div><h2>Teacher's comment</h2><div class="comment">${esc(comment)}</div></div>
      ${o.nextTerm ? `<p><b>Next term begins:</b> ${esc(o.nextTerm)}</p>` : ''}
      <div class="sign"><div>Class teacher</div><div>Principal</div><div>Parent / guardian</div></div>
      ${o.company ? `<div class="legend" style="text-align:center;margin-top:3mm">${companyFooter(o.company)}</div>` : ''}
    </section>`;
  });
  return openDoc(reports.length === 1 ? `Report card — ${reports[0].student.displayName}` : 'Report cards', css, pages.join(''));
}

export const CERTIFICATE_TEMPLATES = [
  { id: 'achievement', title: 'Certificate of Achievement', line: 'for outstanding effort and achievement', icon: '🏆' },
  { id: 'reader', title: 'Star Reader', line: 'for a wonderful love of reading', icon: '📚' },
  { id: 'completion', title: 'Certificate of Completion', line: 'for successfully completing', icon: '🎓' },
  { id: 'attendance', title: 'Perfect Attendance', line: 'for being at school every day', icon: '🌟' },
  { id: 'merit', title: 'Certificate of Merit', line: 'for excellent behaviour and kindness', icon: '🏅' },
];
export interface CertificateOptions { title: string; line: string; detail?: string; icon?: string; date?: string; signer?: string; signer2?: string; school?: string }

/** Landscape A4 certificate, one per name. */
export function printCertificates(names: string[], brand: Branding, o: CertificateOptions) {
  const p = palette(brand.primaryColor);
  const css = `
    .sheet{padding:10mm}
    .frame{height:100%;border:3mm solid ${p[600]};outline:1mm solid ${p[600]};outline-offset:-6mm;border-radius:4mm;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16mm 24mm;
      background:radial-gradient(circle at 0 0, ${p[100]} 0 26mm, transparent 26.2mm), radial-gradient(circle at 100% 100%, ${p[100]} 0 26mm, transparent 26.2mm), #fff}
    .head{display:flex;align-items:center;gap:3mm;font-weight:700;color:${p[800]};font-size:15px} .logo{height:13mm;max-width:50mm;object-fit:contain} .logo-txt{font-size:26px}
    .icon{font-size:40px;margin:5mm 0 1mm}
    h1{font-family:Georgia,"Times New Roman",serif;font-size:40px;margin:1mm 0;color:${p[800]};letter-spacing:.02em}
    .pre{font-size:15px;color:#475569;margin-top:4mm} .name{font-family:Georgia,"Times New Roman",serif;font-size:42px;font-style:italic;color:#0f172a;border-bottom:1px solid #94a3b8;padding:0 14mm 1mm;margin:3mm 0}
    .line{font-size:17px;color:#334155;max-width:200mm} .detail{font-size:19px;font-weight:700;color:${p[700]};margin-top:1mm}
    .foot{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16mm;width:100%;margin-top:auto;align-items:end;font-size:12px;color:#475569}
    .foot .sig{border-top:1px solid #94a3b8;padding-top:1.5mm} .foot b{display:block;color:#0f172a;font-size:13px}
    .seal{width:24mm;height:24mm;margin:0 auto;border-radius:50%;background:${p[600]};color:#fff;display:grid;place-items:center;font-size:30px;box-shadow:0 0 0 1.5mm #fff,0 0 0 2.2mm ${p[600]}}`;
  const pages = names.map((n) => `<section class="sheet"><div class="frame">
      <div class="head">${brandHead(brand)}<span>${esc(o.school ?? brand.name)}</span></div>
      <div class="icon">${esc(o.icon ?? '🏆')}</div><h1>${esc(o.title)}</h1>
      <div class="pre">This certificate is proudly presented to</div><div class="name">${esc(n)}</div>
      <div class="line">${esc(o.line)}</div>${o.detail ? `<div class="detail">${esc(o.detail)}</div>` : ''}
      <div class="foot"><div class="sig"><b>${esc(o.signer ?? '')}</b>Teacher</div><div class="seal">★</div><div class="sig"><b>${esc(o.signer2 ?? '')}</b>Principal · ${esc(o.date || today())}</div></div>
    </div></section>`);
  return openDoc(o.title, css, pages.join(''), true);
}

const ROMAN = 'ABCDEFGH';
/** Shuffle with a fixed seed so Version B is the same every time it is printed. */
function seeded<T>(a: T[], seed: number): T[] { const b = [...a]; let s = seed; for (let i = b.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor((s / 233280) * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

export interface ExamPrint { title: string; term?: string; examDate?: string | null; durationMin: number; instructions: string; total: number; school?: string; className?: string; classSection?: string; subject?: string | null;
  items: { id: string; section: string; type: string; prompt: string; options: string[]; answer: any[]; marks: number; lines: number }[] }

/** A4 question paper (or its answer key). Version B shuffles questions within each section and the MCQ choices. */
export function printExamPaper(e: ExamPrint, brand: Branding, o: { key?: boolean; version?: 'A' | 'B' } = {}) {
  const p = palette(brand.primaryColor); const B = o.version === 'B';
  const sections = [...new Set(e.items.map((i) => i.section))].sort();
  let n = 0;
  const body = sections.map((sec, si) => {
    let items = e.items.filter((i) => i.section === sec);
    if (B) items = seeded(items, 7 + si);
    const marks = items.reduce((s, i) => s + i.marks, 0);
    return `<div class="sec"><h2>Section ${esc(sec)} <span>(${marks} mark${marks === 1 ? '' : 's'})</span></h2>${items.map((it) => {
      n++;
      let opts = it.options.map((t, k) => ({ t, k })); if (B && it.type === 'MCQ') opts = seeded(opts, n * 31);
      const right = it.type === 'MCQ' ? opts.findIndex((x) => x.k === it.answer?.[0]) : -1;
      const ans = it.type === 'MCQ' ? `${ROMAN[right] ?? '?'}) ${esc(opts[right]?.t ?? '')}` : it.type === 'TRUE_FALSE' ? (it.answer?.[0] ? 'True' : 'False') : (it.answer ?? []).map(esc).join(' / ') || '<i>Teacher to mark</i>';
      return `<div class="q"><div class="qh"><b>${n}.</b> <span class="pr">${esc(it.prompt).replace(/_{3,}/g, '<span class="blank"></span>')}</span><span class="mk">[${it.marks}]</span></div>
        ${o.key ? `<div class="ans">✔ ${ans}</div>` : it.type === 'MCQ' ? `<div class="opts">${opts.map((x, k) => `<span>${ROMAN[k]}) ${esc(x.t)}</span>`).join('')}</div>`
          : it.type === 'TRUE_FALSE' ? '<div class="opts"><span>☐ True</span><span>☐ False</span></div>'
          : it.lines ? `<div class="lines">${'<i></i>'.repeat(it.lines)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }).join('');
  const css = `.sheet{height:auto;min-height:297mm;padding:14mm 16mm;font-size:13px;line-height:1.45}
    .top{display:flex;align-items:center;gap:4mm;border-bottom:2.5px solid ${p[600]};padding-bottom:3mm} .logo{height:14mm;max-width:40mm;object-fit:contain} .logo-txt{font-size:30px}
    .top h1{margin:0;font-size:18px;color:${p[800]}} .top .sub{color:#475569;font-size:12px} .ver{margin-left:auto;text-align:right;font-weight:800;color:${p[700]}}
    .meta{display:grid;grid-template-columns:repeat(4,1fr);gap:1mm 4mm;margin:3mm 0;font-size:12px} .meta b{display:block;font-size:13px}
    .who{display:grid;grid-template-columns:2fr 1fr 1fr;gap:6mm;margin:3mm 0 4mm} .who div{border-bottom:1px solid #64748b;padding-top:5mm;font-size:11px;color:#475569}
    .ins{background:${p[50]};border-radius:2mm;padding:2mm 3mm;margin-bottom:3mm;white-space:pre-wrap}
    .sec h2{font-size:14px;margin:5mm 0 2mm;color:${p[700]};border-bottom:1px solid #e2e8f0;padding-bottom:1mm} .sec h2 span{font-weight:400;color:#475569;font-size:12px}
    .q{margin:0 0 3.5mm;break-inside:avoid} .qh{display:flex;gap:2mm} .pr{flex:1;white-space:pre-wrap} .mk{color:#475569;white-space:nowrap}
    .blank{display:inline-block;width:28mm;border-bottom:1px solid #334155;margin:0 1mm}
    .opts{display:grid;grid-template-columns:1fr 1fr;gap:1mm 6mm;margin:1.5mm 0 0 6mm} .lines{margin:1mm 0 0 6mm} .lines i{display:block;border-bottom:1px solid #cbd5e1;height:7.5mm}
    .ans{margin:1mm 0 0 6mm;color:#047857;font-weight:600} .end{text-align:center;margin-top:6mm;color:#475569;font-size:12px}`;
  const head = `<div class="top">${brandHead(brand)}<div><h1>${esc(e.school ?? brand.name)}</h1><div class="sub">${esc([e.term, e.subject].filter(Boolean).join(' · '))}</div></div>
    <div class="ver">${o.key ? 'ANSWER KEY' : ''}${o.version ? `<br>Version ${o.version}` : ''}</div></div>
    <div class="meta"><div>Paper<b>${esc(e.title)}</b></div><div>Class<b>${esc([e.className, e.classSection].filter(Boolean).join(' — '))}</b></div>
      <div>Time<b>${e.durationMin} minutes</b></div><div>Total marks<b>${e.total}</b></div></div>
    ${o.key ? '' : `<div class="who"><div>Name</div><div>Roll no.</div><div>Date${e.examDate ? `: ${new Date(e.examDate + 'T12:00:00').toLocaleDateString()}` : ''}</div></div>`}
    ${e.instructions && !o.key ? `<div class="ins"><b>Instructions:</b> ${esc(e.instructions)}</div>` : ''}`;
  return openDoc(`${e.title}${o.key ? ' — answer key' : ''}${o.version ? ` (Version ${o.version})` : ''}`, css, `<section class="sheet">${head}${body}<div class="end">— End of paper —</div></section>`);
}

/** A4 class result sheet for an exam or an assessment: marks, %, grade, pass/fail, position, with signature lines. */
export interface ResultSheet { title: string; kind: string; school?: string; className?: string; subject?: string | null; term?: string | null; date?: string | null; total: number; passPercent: number;
  rows: { name: string; username?: string; marks: number | null; percent: number | null; grade: string | null; result: string; rank: number | null; remarks?: string }[];
  stats?: { average?: number | null; highest?: number | null; lowest?: number | null; passed: number; failed: number; absent: number } | null }
export function printResultSheet(r: ResultSheet, brand: Branding) {
  const p = palette(brand.primaryColor);
  const label: Record<string, string> = { PASS: 'Pass', FAIL: 'Fail', ABSENT: 'Absent', PENDING: '—' };
  const rows = r.rows.map((x, i) => `<tr class="${x.result.toLowerCase()}"><td>${i + 1}</td><td>${esc(x.name)}${x.username ? `<div class="u">${esc(x.username)}</div>` : ''}</td>
    <td class="n">${x.marks === null ? '—' : x.marks}</td><td class="n">${x.percent === null ? '—' : `${x.percent}%`}</td><td class="n">${esc(x.grade ?? '—')}</td>
    <td><span class="b">${label[x.result] ?? x.result}</span></td><td class="n">${x.rank ?? '—'}</td><td class="rm">${esc(x.remarks ?? '')}</td></tr>`).join('');
  const st = r.stats;
  const css = `.sheet{height:auto;min-height:297mm;padding:14mm 14mm;font-size:12px}
    .top{display:flex;align-items:center;gap:4mm;border-bottom:2.5px solid ${p[600]};padding-bottom:3mm} .logo{height:14mm;max-width:40mm;object-fit:contain} .logo-txt{font-size:30px}
    .top h1{margin:0;font-size:18px;color:${p[800]}} .top .sub{color:#475569} .kind{margin-left:auto;font-weight:800;color:${p[700]};text-align:right}
    .meta{display:grid;grid-template-columns:repeat(5,1fr);gap:2mm;margin:3mm 0} .meta b{display:block;font-size:13px}
    .sum{display:flex;gap:3mm;margin:2mm 0 4mm} .sum div{flex:1;border:1px solid #e2e8f0;border-radius:2mm;padding:2mm;text-align:center} .sum b{display:block;font-size:16px;color:${p[700]}}
    table{width:100%;border-collapse:collapse} th{background:${p[50]};text-align:left;font-size:11px;color:#334155;padding:1.6mm 2mm;border-bottom:1.5px solid ${p[500]}}
    td{padding:1.5mm 2mm;border-bottom:1px solid #e2e8f0;vertical-align:top} td.n{text-align:center;font-variant-numeric:tabular-nums} .u{color:#64748b;font-size:10px}
    .b{display:inline-block;border-radius:9px;padding:0.4mm 2.4mm;font-weight:700;font-size:11px} .pass .b{background:#dcfce7;color:#166534} .fail .b{background:#fee2e2;color:#b91c1c} .absent .b{background:#f1f5f9;color:#475569}
    .rm{color:#475569;font-size:11px} .sign{display:flex;justify-content:space-between;margin-top:14mm} .sign div{width:55mm;border-top:1px solid #334155;padding-top:1mm;text-align:center;color:#475569}
    tr{break-inside:avoid}`;
  const body = `<section class="sheet"><div class="top">${brandHead(brand)}<div><h1>${esc(r.school ?? brand.name)}</h1><div class="sub">${esc([r.term, r.subject].filter(Boolean).join(' · '))}</div></div><div class="kind">RESULT SHEET<br><small>${esc(r.kind)}</small></div></div>
    <div class="meta"><div>${esc(r.kind)}<b>${esc(r.title)}</b></div><div>Class<b>${esc(r.className ?? '')}</b></div><div>Date<b>${r.date ? esc(new Date(r.date.length === 10 ? r.date + 'T12:00:00' : r.date).toLocaleDateString()) : '—'}</b></div><div>Total marks<b>${r.total}</b></div><div>Pass mark<b>${r.passPercent}%</b></div></div>
    ${st ? `<div class="sum"><div><b>${r.rows.length}</b>Students</div><div><b>${st.passed}</b>Passed</div><div><b>${st.failed}</b>Failed</div><div><b>${st.absent}</b>Absent</div><div><b>${st.average ?? '—'}</b>Average</div><div><b>${st.highest ?? '—'}</b>Highest</div></div>` : ''}
    <table><thead><tr><th>#</th><th>Student</th><th>Marks</th><th>%</th><th>Grade</th><th>Result</th><th>Position</th><th>Remark</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sign"><div>Class teacher</div><div>Principal</div><div>Date</div></div></section>`;
  return openDoc(`${r.title} — result sheet`, css, body);
}

import type { CompanyInfo } from '@/lib/company';
import { formatMoney } from '@/lib/company';

/** Company details block used at the foot of printed documents. */
export const companyFooter = (c: CompanyInfo) => [c.company.legalName || c.name, c.company.address && `${c.company.address}${c.company.city ? `, ${c.company.city}` : ''}`, c.company.phone, c.company.email, c.company.website?.replace(/^https?:\/\//, '')]
  .filter(Boolean).map((x) => esc(x)).join(' · ');

/** A4 quotation (draft order) or tax invoice (confirmed / fulfilled order) in the company currency, with the second currency and tax. */
export function printOrderDocument(o: any, c: CompanyInfo, brand: Branding) {
  const p = palette(brand.primaryColor); const f = c.finance;
  const invoice = ['CONFIRMED', 'FULFILLED'].includes(o.status);
  const money = (m: number) => formatMoney(m, f.currency, f.decimals);
  const lines = o.lines.map((l: any) => ({ ...l, value: (l.unitPriceMinor ?? 0) * l.studentQty }));
  const subtotal = lines.reduce((n: number, l: any) => n + l.value, 0);
  const tax = Math.round(subtotal * (Number(f.vatRate) || 0) / 100); const total = subtotal + tax;
  const second = f.secondaryCurrency && f.rate ? formatMoney(Math.round(total * f.rate), f.secondaryCurrency) : null;
  const date = new Date(o.confirmedAt ?? o.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const css = `.sheet{height:auto;min-height:297mm;padding:14mm 16mm;font-size:12.5px;display:flex;flex-direction:column}
    .top{display:flex;justify-content:space-between;gap:6mm;border-bottom:3px solid ${p[600]};padding-bottom:4mm} .logo{height:16mm;max-width:50mm;object-fit:contain} .logo-txt{font-size:32px}
    .co{font-size:11.5px;color:#334155;line-height:1.5} .co b{font-size:15px;color:${p[800]}}
    .doc{text-align:right} .doc h1{margin:0;font-size:22px;letter-spacing:.06em;color:${p[700]};text-transform:uppercase} .doc div{font-size:12px;color:#334155}
    .parties{display:grid;grid-template-columns:1fr 1fr;gap:8mm;margin:6mm 0} .parties h3{margin:0 0 1mm;font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:#64748b}
    table{width:100%;border-collapse:collapse} th{background:${p[50]};color:${p[800]};text-align:left;font-size:10.5px;text-transform:uppercase;padding:2mm} td{padding:2mm;border-bottom:1px solid #e2e8f0;vertical-align:top}
    .r{text-align:right;white-space:nowrap} .muted{color:#64748b;font-size:11px}
    .tot{margin-left:auto;margin-top:4mm;width:85mm} .tot div{display:flex;justify-content:space-between;padding:1mm 0} .tot .g{border-top:2px solid ${p[600]};font-weight:800;font-size:15px;padding-top:2mm}
    .pay{margin-top:6mm;background:#f8fafc;border-radius:2mm;padding:3mm 4mm;white-space:pre-wrap} .foot{margin-top:auto;padding-top:8mm;text-align:center;font-size:10.5px;color:#64748b}`;
  const body = `<section class="sheet">
    <div class="top"><div class="co">${brandHead(brand)}<br><b>${esc(c.company.legalName || c.name || brand.name)}</b><br>${esc(c.company.address ?? '')}${c.company.city ? `, ${esc(c.company.city)}` : ''}${c.company.country ? `, ${esc(c.company.country)}` : ''}<br>
      ${[c.company.phone, c.company.email].filter(Boolean).map((x) => esc(x)).join(' · ')}${f.taxNumber ? `<br>${esc(f.taxLabel)} TRN: <b style="font-size:12px">${esc(f.taxNumber)}</b>` : ''}${c.company.registrationNo ? `<br>Licence no.: ${esc(c.company.registrationNo)}` : ''}</div>
      <div class="doc"><h1>${invoice ? (f.vatRate ? 'Tax invoice' : 'Invoice') : 'Quotation'}</h1><div>No. <b>${esc(o.orderNo)}</b></div><div>Date: ${date}</div><div>Academic year: ${esc(o.academicYear?.name ?? '')}</div></div></div>
    <div class="parties"><div><h3>${invoice ? 'Bill to' : 'Prepared for'}</h3><b>${esc(o.school.name)}</b>${o.school.code ? `<div class="muted">School code ${esc(o.school.code)}</div>` : ''}${o.school.city ? `<div>${esc(o.school.city)}</div>` : ''}</div>
      <div><h3>Currency</h3>${esc(f.currency)}${f.secondaryCurrency && f.rate ? `<div class="muted">1 ${esc(f.secondaryCurrency)} = ${(1 / f.rate).toFixed(4)} ${esc(f.currency)}</div>` : ''}</div></div>
    <table><tr><th>Item</th><th class="r">Student seats</th><th class="r">Teacher seats</th><th class="r">Unit price</th><th class="r">Amount</th></tr>
      ${lines.map((l: any) => `<tr><td><b>${esc(l.productName)}</b><div class="muted">${esc(l.sku)}${l.books?.length ? ` · ${esc(l.books.join(', '))}` : ''}</div></td><td class="r">${l.studentQty}</td><td class="r">${l.teacherQty} <span class="muted">(free)</span></td>
        <td class="r">${money(l.unitPriceMinor ?? 0)}</td><td class="r">${money(l.value)}</td></tr>`).join('')}</table>
    <div class="tot"><div><span>Subtotal</span><span>${money(subtotal)}</span></div>${f.vatRate ? `<div><span>${esc(f.taxLabel)} ${f.vatRate}%</span><span>${money(tax)}</span></div>` : ''}
      <div class="g"><span>Total</span><span>${money(total)}</span></div>${second ? `<div class="muted"><span>Approx. in ${esc(f.secondaryCurrency!)}</span><span>${second}</span></div>` : ''}</div>
    ${f.paymentDetails ? `<div class="pay"><b>Payment details</b>\n${esc(f.paymentDetails)}</div>` : ''}
    ${!invoice ? '<p class="muted">This quotation is valid for 30 days. Licences are issued when the order is confirmed and paid.</p>' : ''}
    <div class="foot">${companyFooter(c)}</div></section>`;
  return openDoc(`${invoice ? 'Invoice' : 'Quotation'} ${o.orderNo}`, css, body);
}

// ------------------------------------------------------------------ evaluation checklists
export const CHECK_SCALES: Record<string, { name: string; levels: { v: number; icon: string; label: string; color: string; bg: string }[] }> = {
  THREE: { name: '3 levels', levels: [
    { v: 3, icon: '✅', label: 'Achieved', color: '#166534', bg: '#dcfce7' }, { v: 2, icon: '🔸', label: 'Developing', color: '#92400e', bg: '#fef3c7' }, { v: 1, icon: '⭕', label: 'Not yet', color: '#b91c1c', bg: '#fee2e2' }] },
  FOUR: { name: '4 levels', levels: [
    { v: 4, icon: '⭐', label: 'Excellent', color: '#1e40af', bg: '#dbeafe' }, { v: 3, icon: '✅', label: 'Good', color: '#166534', bg: '#dcfce7' },
    { v: 2, icon: '🔸', label: 'Developing', color: '#92400e', bg: '#fef3c7' }, { v: 1, icon: '⭕', label: 'Needs help', color: '#b91c1c', bg: '#fee2e2' }] },
  YESNO: { name: 'Yes / No', levels: [{ v: 2, icon: '✅', label: 'Yes', color: '#166534', bg: '#dcfce7' }, { v: 1, icon: '✖', label: 'Not yet', color: '#b91c1c', bg: '#fee2e2' }] },
};
export interface ChecklistPrint { title: string; term: string; scale: string; className: string; year?: string; teacher?: string; school?: string;
  items: { id: string; area: string; label: string }[]; students: { name: string; username?: string; marks: Record<string, number>; comment: string }[] }

/** One A4 page per student (report), or one class sheet (landscape grid). */
export function printChecklists(c: ChecklistPrint, brand: Branding, mode: 'students' | 'class') {
  const p = palette(brand.primaryColor); const scale = CHECK_SCALES[c.scale] ?? CHECK_SCALES.THREE;
  const lv = (v?: number) => scale.levels.find((l) => l.v === v);
  const key = scale.levels.map((l) => `<span class="k" style="background:${l.bg};color:${l.color}">${l.icon} ${esc(l.label)}</span>`).join(' ');
  const head = (kind: string) => `<div class="top">${brandHead(brand)}<div><h1>${esc(c.school ?? brand.name)}</h1><div class="sub">${esc([c.term, c.year].filter(Boolean).join(' · '))}</div></div><div class="kind">${kind}</div></div>`;
  const base = `.top{display:flex;align-items:center;gap:4mm;border-bottom:2.5px solid ${p[600]};padding-bottom:3mm} .logo{height:14mm;max-width:40mm;object-fit:contain} .logo-txt{font-size:30px}
    .top h1{margin:0;font-size:18px;color:${p[800]}} .top .sub{color:#475569} .kind{margin-left:auto;font-weight:800;color:${p[700]};text-align:right}
    .k{display:inline-block;border-radius:9px;padding:0.4mm 2.4mm;font-weight:700;font-size:10.5px;margin:0 1mm 1mm 0}
    table{width:100%;border-collapse:collapse} th{background:${p[50]};text-align:left;font-size:11px;color:#334155;padding:1.6mm 2mm;border-bottom:1.5px solid ${p[500]}}
    td{padding:1.4mm 2mm;border-bottom:1px solid #e2e8f0;vertical-align:middle} tr{break-inside:avoid} .area td{background:#f8fafc;font-weight:700;color:${p[800]};font-size:11px}
    .sign{display:flex;justify-content:space-between;margin-top:12mm} .sign div{width:50mm;border-top:1px solid #334155;padding-top:1mm;text-align:center;color:#475569}`;
  if (mode === 'students') {
    const css = `.sheet{height:auto;min-height:297mm;padding:13mm 14mm;font-size:12px} ${base}
      .meta{display:grid;grid-template-columns:2fr 1fr 1fr;gap:2mm;margin:3mm 0} .meta b{display:block;font-size:14px}
      .lvl{white-space:nowrap;text-align:center;width:34mm} .cm{margin-top:4mm;border:1px solid #e2e8f0;border-radius:2mm;padding:3mm;min-height:18mm} .cm b{display:block;color:${p[700]};margin-bottom:1mm}
      .sum{display:flex;gap:2mm;margin:2mm 0 3mm} .sum div{flex:1;border:1px solid #e2e8f0;border-radius:2mm;padding:1.5mm;text-align:center} .sum b{display:block;font-size:15px}`;
    const body = c.students.map((s) => {
      let area = '';
      const rows = c.items.map((it) => {
        const l = lv(s.marks[it.id]);
        const a = it.area && it.area !== area ? `<tr class="area"><td colspan="2">${esc(it.area)}</td></tr>` : ''; area = it.area || area;
        return `${a}<tr><td>${esc(it.label)}</td><td class="lvl">${l ? `<span class="k" style="background:${l.bg};color:${l.color}">${l.icon} ${esc(l.label)}</span>` : '<span style="color:#94a3b8">—</span>'}</td></tr>`;
      }).join('');
      const counts = scale.levels.map((l) => `<div style="background:${l.bg};color:${l.color}"><b>${c.items.filter((it) => s.marks[it.id] === l.v).length}</b>${l.icon} ${esc(l.label)}</div>`).join('');
      return `<section class="sheet">${head('CHECKLIST REPORT')}
        <div class="meta"><div>Student<b>${esc(s.name)}</b></div><div>Class<b>${esc(c.className)}</b></div><div>Checklist<b>${esc(c.title)}</b></div></div>
        <div class="sum">${counts}</div>
        <table><thead><tr><th>Skill / criterion</th><th class="lvl">Level</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="cm"><b>Teacher's comment</b>${esc(s.comment) || '&nbsp;'}</div>
        <div class="sign"><div>Class teacher${c.teacher ? `<br><small>${esc(c.teacher)}</small>` : ''}</div><div>Principal</div><div>Parent</div></div></section>`;
    }).join('');
    return openDoc(`${c.title} — student reports`, css, body);
  }
  const css = `.sheet{height:auto;min-height:210mm;padding:10mm 10mm;font-size:10.5px} ${base}
    .grid th.it{writing-mode:vertical-rl;transform:rotate(180deg);white-space:normal;height:42mm;max-width:9mm;font-size:9.5px;vertical-align:bottom;text-align:left}
    .grid td.c{text-align:center;padding:0.8mm;width:8mm;font-size:12px} .grid td.n{white-space:nowrap;font-weight:600}`;
  const rows = c.students.map((s, i) => `<tr><td>${i + 1}</td><td class="n">${esc(s.name)}</td>${c.items.map((it) => { const l = lv(s.marks[it.id]); return `<td class="c" style="${l ? `background:${l.bg}` : ''}">${l ? l.icon : ''}</td>`; }).join('')}</tr>`).join('');
  const body = `<section class="sheet">${head(`CLASS CHECKLIST<br><small>${esc(c.className)}</small>`)}<p style="margin:2mm 0"><b>${esc(c.title)}</b> &nbsp; ${key}</p>
    <table class="grid"><thead><tr><th>#</th><th>Student</th>${c.items.map((it) => `<th class="it">${esc(it.label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <div class="sign"><div>Class teacher</div><div>Principal</div><div>Date</div></div></section>`;
  return openDoc(`${c.title} — class sheet`, css, body, true);
}

/** Blank marks sheet with every student's name: one column per exam, written in by hand (marks already entered can be shown). */
export function printMarksSheet(d: { school?: string; className?: string; classSection?: string; academicYear?: string; term?: string | null;
  students: { id: string; displayName: string; username: string }[]; exams: { id: string; title: string; subject?: string | null; examDate?: string | null; total: number }[] },
  brand: Branding, filled?: Record<string, string>) {
  const p = palette(brand.primaryColor);
  const wide = d.exams.length > 4;
  const cls = [d.className, d.classSection].filter(Boolean).join(' ');
  const head = d.exams.map((e) => `<th class="x">${esc(e.title)}${e.subject && !e.title.toLowerCase().includes(e.subject.toLowerCase()) ? `<div class="u">${esc(e.subject)}</div>` : ''}<div class="o">out of ${e.total}</div></th>`).join('');
  const rows = d.students.map((s, i) => `<tr><td class="n">${i + 1}</td><td>${esc(s.displayName)}<div class="u">${esc(s.username)}</div></td>${d.exams.map((e) => `<td class="m">${esc(filled?.[`${e.id}|${s.id}`] ?? '')}</td>`).join('')}</tr>`).join('');
  const css = `.sheet{height:auto;min-height:${wide ? '210mm' : '297mm'};padding:12mm 12mm;font-size:12px}
    .top{display:flex;align-items:center;gap:4mm;border-bottom:2.5px solid ${p[600]};padding-bottom:3mm} .logo{height:14mm;max-width:40mm;object-fit:contain} .logo-txt{font-size:30px}
    .top h1{margin:0;font-size:18px;color:${p[800]}} .top .sub{color:#475569} .kind{margin-left:auto;font-weight:800;color:${p[700]};text-align:right}
    .meta{display:flex;gap:8mm;margin:3mm 0 4mm} .meta b{display:block;font-size:13px}
    table{width:100%;border-collapse:collapse} thead{display:table-header-group} th{background:${p[50]};text-align:left;font-size:11px;color:#334155;padding:1.6mm 2mm;border:1px solid #cbd5e1;vertical-align:bottom}
    th.x{text-align:center;min-width:22mm} .o{font-weight:400;color:#64748b;font-size:10px} td{padding:0 2mm;height:9mm;border:1px solid #cbd5e1;vertical-align:middle}
    td.n{text-align:center;color:#64748b;width:9mm} td.m{text-align:center;font-size:14px;font-weight:600} .u{color:#64748b;font-size:9.5px;font-weight:400}
    tr{break-inside:avoid} .note{margin-top:3mm;color:#475569;font-size:11px} .sign{display:flex;justify-content:space-between;margin-top:14mm} .sign div{width:55mm;border-top:1px solid #334155;padding-top:1mm;text-align:center;color:#475569}`;
  const body = `<section class="sheet"><div class="top">${brandHead(brand)}<div><h1>${esc(d.school ?? brand.name)}</h1><div class="sub">${esc([d.academicYear, d.term].filter(Boolean).join(' · '))}</div></div><div class="kind">MARKS SHEET</div></div>
    <div class="meta"><div>Class<b>${esc(cls)}</b></div>${d.term ? `<div>Term<b>${esc(d.term)}</b></div>` : ''}<div>Students<b>${d.students.length}</b></div><div>Exams<b>${d.exams.length}</b></div></div>
    <table><thead><tr><th>#</th><th>Student</th>${head}</tr></thead><tbody>${rows}</tbody></table>
    <p class="note">Write the marks in each box. Write <b>A</b> if the student was absent. Then type them in the app, or fill the Excel sheet and upload it.</p>
    <div class="sign"><div>Class teacher</div><div>Principal</div><div>Date</div></div></section>`;
  return openDoc(`${cls}${d.term ? ` ${d.term}` : ''} — marks sheet`, css, body, wide);
}

/** A seating plan on one landscape page, with the students who have no seat yet. */
export function printSeatingPlan(d: { title: string; className?: string; svg: string; students: { name: string; seated: boolean }[] }, brand: Branding) {
  const p = palette(brand.primaryColor);
  const missing = d.students.filter((s) => !s.seated);
  const css = `.sheet{padding:10mm 12mm;display:flex;flex-direction:column}
    .top{display:flex;align-items:center;gap:4mm;border-bottom:2.5px solid ${p[600]};padding-bottom:2.5mm} .logo{height:12mm;max-width:40mm;object-fit:contain} .logo-txt{font-size:26px}
    .top h1{margin:0;font-size:18px;color:${p[800]}} .top .sub{color:#475569;font-size:12px} .kind{margin-left:auto;text-align:right;font-size:12px;color:#475569}
    .plan{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding-top:3mm} .plan svg{max-width:100%;max-height:100%;width:auto;height:100%}
    .miss{font-size:11px;color:#92400e;margin-top:2mm}`;
  const body = `<div class="bar"><button onclick="print()">Print</button></div><div class="sheet">
    <div class="top">${brandHead(brand)}<div><h1>${esc(d.title)}</h1><div class="sub">${esc(brand.name ?? '')}${d.className ? ` · ${esc(d.className)}` : ''}</div></div>
      <div class="kind"><b>Seating plan</b><br>${d.students.length - missing.length} of ${d.students.length} students seated<br>${today()}</div></div>
    <div class="plan">${d.svg}</div>
    ${missing.length ? `<div class="miss">Without a seat: ${missing.map((s) => esc(s.name)).join(', ')}</div>` : ''}</div>`;
  return openDoc(`${d.title} — seating plan`, css, body, true);
}

// ---------------------------------------------------------------- Teacher Training (academy)
export interface AcademyCert { number: string; name: string; course: string; code: string; hours: number; school?: string; issuedAt: string; score?: number | null }
export interface AcademySettings { academyName: string; certTitle: string; certLine: string; certNote: string; signer1Name: string; signer1Title: string; signer2Name: string; signer2Title: string }
/** Landscape A4 professional development certificate with a QR code that opens the public check page. */
export function printAcademyCertificate(c: AcademyCert, s: AcademySettings, brand: Branding, qr: string, verifyUrl: string) {
  const p = palette(brand.primaryColor);
  const css = `
    .sheet{padding:9mm}
    .frame{height:100%;border:1.2mm solid ${p[700]};outline:.4mm solid ${p[700]};outline-offset:-3.2mm;position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:13mm 22mm 10mm;
      background:linear-gradient(135deg, ${p[50]} 0 18%, #fff 18% 82%, ${p[50]} 82%)}
    .head{display:flex;align-items:center;gap:3mm;font-weight:700;color:${p[800]};font-size:14px;letter-spacing:.04em;text-transform:uppercase} .logo{height:12mm;max-width:46mm;object-fit:contain} .logo-txt{font-size:24px}
    h1{font-family:Georgia,"Times New Roman",serif;font-size:36px;margin:7mm 0 1mm;color:${p[800]}}
    .pre{font-size:14px;color:#475569;margin-top:5mm} .name{font-family:Georgia,"Times New Roman",serif;font-size:38px;font-style:italic;color:#0f172a;border-bottom:1px solid #94a3b8;padding:0 14mm 1mm;margin:2mm 0 3mm}
    .line{font-size:15px;color:#334155} .course{font-size:21px;font-weight:700;color:${p[700]};margin-top:2mm;max-width:220mm}
    .meta{display:flex;gap:9mm;justify-content:center;font-size:12.5px;color:#334155;margin-top:4mm} .meta b{display:block;font-size:14px;color:#0f172a}
    .foot{display:grid;grid-template-columns:1fr auto 1fr;gap:12mm;width:100%;margin-top:auto;align-items:end;font-size:11.5px;color:#475569}
    .sig{border-top:1px solid #94a3b8;padding-top:1.5mm;min-height:10mm} .sig b{display:block;color:#0f172a;font-size:13px;min-height:4.5mm}
    .qr{text-align:center;font-size:9.5px;color:#475569} .qr img{width:26mm;height:26mm;display:block;margin:0 auto 1mm}
    .note{font-size:9.5px;color:#64748b;margin-top:3mm;max-width:230mm}`;
  const body = `<section class="sheet"><div class="frame">
      <div class="head">${brandHead(brand)}<span>${esc(s.academyName)}</span></div>
      <h1>${esc(s.certTitle)}</h1>
      <div class="pre">This is to certify that</div><div class="name">${esc(c.name)}</div>
      <div class="line">${esc(s.certLine)}</div><div class="course">${esc(c.course)} <span style="font-weight:400;color:#64748b">(${esc(c.code)})</span></div>
      <div class="meta"><div>Completed on<b>${esc(new Date(c.issuedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))}</b></div>
        <div>Learning hours<b>${esc(c.hours)}</b></div>${c.school ? `<div>School<b>${esc(c.school)}</b></div>` : ''}<div>Certificate no.<b>${esc(c.number)}</b></div></div>
      <div class="foot"><div class="sig"><b>${esc(s.signer1Name)}</b>${esc(s.signer1Title)}</div>
        <div class="qr"><img src="${qr}" alt="QR code">Scan to check<br>${esc(verifyUrl.replace(/^https?:\/\//, ''))}</div>
        <div class="sig"><b>${esc(s.signer2Name)}</b>${esc(s.signer2Title)}</div></div>
      <div class="note">${esc(s.certNote)}</div>
    </div></section>`;
  return openDoc(`${s.certTitle} — ${c.course}`, css, body, true);
}

/** A module worksheet / template to print or save as PDF, with space to write. */
export function printWorksheet(o: { course: string; module: string; title: string; items: string[]; journal?: string[] }, brand: Branding) {
  const p = palette(brand.primaryColor);
  const css = `.sheet{padding:16mm 16mm 12mm;height:auto;min-height:297mm} .head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid ${p[600]};padding-bottom:3mm;color:${p[800]};font-weight:700}
    .logo{height:10mm} .logo-txt{font-size:20px} h1{font-size:22px;margin:6mm 0 1mm;color:#0f172a} .sub{color:#64748b;font-size:13px;margin-bottom:5mm}
    .row{border:1px solid #cbd5e1;border-radius:2mm;padding:2.5mm 3mm;margin-bottom:3mm;break-inside:avoid} .row b{font-size:13px;color:#0f172a} .lines{height:22mm;background:repeating-linear-gradient(#fff 0 6.6mm,#e2e8f0 6.6mm 6.9mm)}
    h2{font-size:15px;margin:6mm 0 2mm;color:${p[700]}} .name{display:flex;gap:6mm;font-size:12px;color:#475569;margin-bottom:4mm} .name span{flex:1;border-bottom:1px solid #94a3b8;padding-bottom:1mm}`;
  const box = (t: string) => `<div class="row"><b>${esc(t)}</b><div class="lines"></div></div>`;
  const body = `<section class="sheet"><div class="head">${brandHead(brand)}<span>${esc(o.course)}</span></div>
    <h1>${esc(o.title)}</h1><div class="sub">${esc(o.module)}</div><div class="name"><span>Name:</span><span>Date:</span><span>Class / group:</span></div>
    ${o.items.map(box).join('')}${o.journal?.length ? `<h2>Reflective journal</h2>${o.journal.map(box).join('')}` : ''}</section>`;
  return openDoc(o.title, css, body);
}

/** A simple table report (for "Save as PDF"). */
export function printTableReport(o: { title: string; sub?: string; head: string[]; rows: (string | number | null | undefined)[][]; summary?: [string, string | number][] }, brand: Branding) {
  const p = palette(brand.primaryColor);
  const css = `.sheet{padding:12mm;height:auto;min-height:210mm} .head{display:flex;gap:3mm;align-items:center;color:${p[800]};font-weight:700} .logo{height:9mm} .logo-txt{font-size:18px}
    h1{font-size:20px;margin:4mm 0 0} .sub{color:#64748b;font-size:12px;margin-bottom:4mm} .sum{display:flex;gap:4mm;margin:3mm 0 5mm} .sum div{border:1px solid #cbd5e1;border-radius:2mm;padding:2mm 4mm;font-size:11px;color:#475569} .sum b{display:block;font-size:16px;color:#0f172a}
    table{width:100%;border-collapse:collapse;font-size:11px} th{background:${p[50]};color:${p[800]};text-align:left;padding:2mm;border-bottom:1px solid #cbd5e1} td{padding:1.8mm 2mm;border-bottom:1px solid #e2e8f0} tr{break-inside:avoid}`;
  const body = `<section class="sheet"><div class="head">${brandHead(brand)}<span>${esc(brand.name)}</span></div><h1>${esc(o.title)}</h1><div class="sub">${esc(o.sub ?? '')} · ${esc(today())}</div>
    ${o.summary ? `<div class="sum">${o.summary.map(([k, v]) => `<div>${esc(k)}<b>${esc(v)}</b></div>`).join('')}</div>` : ''}
    <table><thead><tr>${o.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${o.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
  return openDoc(o.title, css, body, true);
}
