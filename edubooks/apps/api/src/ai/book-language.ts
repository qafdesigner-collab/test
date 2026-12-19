/**
 * Which language a book is written in, what kind of subject it is, and which learning standards the AI should compare it with.
 * Books come in many languages (Arabic, French, German, English, Urdu…) and subjects (languages, maths, science…), so the
 * AI is told the book's language (to read it properly and quote it) and the frameworks that fit, and writes English plus
 * the book's own language.
 */

export type BookLang = { code: string; name: string; native: string; rtl: boolean };

export const LANGS: (BookLang & { names: RegExp; words?: string[] })[] = [
  { code: 'en', name: 'English', native: 'English', rtl: false, names: /\b(english|phonics)\b|انجليزي|إنجليزي|انگریزی/i,
    words: ['the', 'and', 'is', 'of', 'to', 'in', 'with', 'you', 'this', 'what', 'are', 'it'] },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true, names: /\barabic\b|عربي|العربية|اللغة العربية/i },
  { code: 'fr', name: 'French', native: 'Français', rtl: false, names: /\b(french|fran[çc]ais(e)?)\b|فرنسي|فرانسیسی/i,
    words: ['le', 'la', 'les', 'des', 'est', 'et', 'une', 'dans', 'pour', 'avec', 'je', 'tu', 'il', 'elle', 'du', 'au', 'sont', 'qui'] },
  { code: 'de', name: 'German', native: 'Deutsch', rtl: false, names: /\b(german|deutsch)\b|ألماني|جرمن/i,
    words: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'mit', 'ich', 'du', 'wir', 'sie', 'auf', 'den', 'dem', 'sind', 'zu'] },
  { code: 'es', name: 'Spanish', native: 'Español', rtl: false, names: /\b(spanish|espa[ñn]ol)\b|إسباني/i,
    words: ['el', 'los', 'las', 'que', 'una', 'por', 'con', 'para', 'es', 'y', 'del', 'yo', 'son', 'muy'] },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true, names: /\burdu\b|اردو|أردو/i },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', rtl: false, names: /\bhindi\b|हिन्दी|हिंदी/i },
];

export const langOf = (code?: string | null): BookLang | null => {
  const l = LANGS.find((x) => x.code === code); return l ? { code: l.code, name: l.name, native: l.native, rtl: l.rtl } : null;
};

/**
 * The book's language: a language named in the subject or title wins (an "Arabic" or "French" book), else the script and
 * the most common small words of its pages. English when nothing is clear.
 */
export function detectLanguage(subject: string | null | undefined, title: string | null | undefined, text: string): BookLang & { from: 'subject' | 'pages' | 'default' } {
  const pick = (code: string, from: 'subject' | 'pages' | 'default') => ({ ...langOf(code)!, from });
  for (const s of [subject ?? '', title ?? '']) {
    const hit = LANGS.find((l) => l.code !== 'en' && l.names.test(s)); if (hit) return pick(hit.code, 'subject');
  }
  const t = (text ?? '').slice(0, 20000);
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  if (letters >= 40) {
    const arabicScript = (t.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
    if (arabicScript / letters > 0.3) {
      // letters used in Urdu but not in Arabic
      const urdu = (t.match(/[ٹڈڑںےۓہھ]/g) ?? []).length;
      return pick(urdu / arabicScript > 0.02 ? 'ur' : 'ar', 'pages');
    }
    const deva = (t.match(/[\u0900-\u097F]/g) ?? []).length;
    if (deva / letters > 0.3) return pick('hi', 'pages');
    const words = (t.toLowerCase().match(/\p{L}+/gu) ?? []);
    if (words.length >= 20) {
      const count = new Map<string, number>(); for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
      let best = 'en'; let top = 0;
      for (const l of LANGS) { if (!l.words) continue; const n = l.words.reduce((s, w) => s + (count.get(w) ?? 0), 0); if (n > top) { top = n; best = l.code; } }
      if (top >= 5 && top / words.length > 0.04) return pick(best, 'pages');
    }
  }
  if (LANGS[0].names.test(subject ?? '')) return pick('en', 'subject');
  return pick('en', 'default');
}

export type SubjectKind = 'language' | 'math' | 'science' | 'social' | 'religion' | 'computing' | 'arts' | 'other';

export function subjectKind(subject: string | null | undefined): SubjectKind {
  const s = subject ?? '';
  if (/math|maths|mathematics|رياضيات|ریاضی|mathématiques|mathe|matemáticas|गणित|numeracy/i.test(s)) return 'math';
  if (/computer|computing|\bict\b|coding|robot|حاسوب|informatique/i.test(s)) return 'computing';
  if (/science|علوم|sciences|naturwissenschaft|ciencias|विज्ञान|biology|chemistry|physics/i.test(s)) return 'science';
  if (/social|history|geography|civics|دراسات|تاريخ|جغرافيا|معاشرتی|moral|citizenship/i.test(s)) return 'social';
  if (/islam|quran|qur'an|إسلام|اسلام|التربية الإسلامية|religion|religious/i.test(s)) return 'religion';
  if (LANGS.some((l) => l.names.test(s)) || /language|literacy|reading|writing|grammar|lughat|لغة|langue|sprache/i.test(s)) return 'language';
  if (/\bart\b|arts|music|craft|drawing|فنون/i.test(s)) return 'arts';
  return 'other';
}

/**
 * The frameworks the AI should compare a book with, by subject and language. The AI names only the ones the book really
 * matches, with the units that show it, and marks them as suggestions unless the book itself prints them.
 */
export function standardsGuide(lang: BookLang, kind: SubjectKind, grade?: string | null): string {
  const L: string[] = [];
  if (kind === 'language') {
    if (lang.code === 'en') L.push(
      'CEFR (Common European Framework of Reference): estimate the level (Pre-A1, A1, A2, B1…) from the vocabulary, grammar and length of texts.',
      'Cambridge English Qualifications for young learners (Pre A1 Starters, A1 Movers, A2 Flyers) and Cambridge Primary English.',
      'Common Core State Standards for English Language Arts (reading foundations, phonics, writing, speaking and listening).',
      'UK National Curriculum English (phonics, reading, writing, spoken language).',
      'For Kindergarten: early literacy goals (phonological awareness, letter knowledge, print concepts).');
    else if (lang.code === 'ar') L.push(
      'UAE Ministry of Education Arabic Language standards (reading, writing, listening, speaking, grammar) — for Arabic as a first language (Arabic A).',
      'Arabic for non-native speakers (Arabic B): ACTFL proficiency levels (Novice, Intermediate…) or a CEFR-style level (A1, A2…).',
      'Arab national curriculum frameworks (for example Saudi, Qatari or Egyptian) when the book follows one of them.',
      'Early Arabic literacy: letter sounds and shapes (أشكال الحروف), harakat (الحركات), reading words and short sentences.');
    else if (lang.code === 'fr') L.push(
      'CECRL / CEFR (Cadre européen commun de référence): estimate the level (A1.1, A1, A2…) from the vocabulary, grammar and texts.',
      'DELF Prim / DELF Junior (A1, A2, B1) — the official French exams for children.',
      'ACTFL proficiency levels for French as a foreign language.',
      'For French as a first language: the French national programme (cycle 1, 2 or 3).');
    else if (lang.code === 'de') L.push(
      'GER / CEFR (Gemeinsamer europäischer Referenzrahmen): estimate the level (A1, A2, B1…) from the vocabulary, grammar and texts.',
      'Goethe-Institut exams for young learners: Fit in Deutsch 1 (A1), Fit in Deutsch 2 (A2), Goethe-Zertifikat.',
      'ACTFL proficiency levels for German as a foreign language.',
      'For German as a first language: the German curriculum (Lehrplan Deutsch, Grundschule).');
    else L.push(
      `CEFR (A1, A2, B1…) or ACTFL levels for ${lang.name} as a foreign language.`,
      `The national curriculum for ${lang.name} as a first language, when the book follows it.`);
  } else if (kind === 'math') L.push(
    'Common Core State Standards for Mathematics (by grade; domains such as Counting & Cardinality, Operations & Algebraic Thinking, Number & Operations in Base Ten, Measurement & Data, Geometry).',
    'Cambridge Primary / Lower Secondary Mathematics curriculum framework (Number, Geometry and Measure, Statistics and Probability).',
    'UK National Curriculum Mathematics (by year group).',
    'UAE Ministry of Education Mathematics standards, or another national curriculum when the book follows it.',
    'Mathematical practices: problem solving, reasoning, use of manipulatives and real-life problems.');
  else if (kind === 'science') L.push(
    'NGSS — Next Generation Science Standards (Life, Physical, Earth and Space science, Engineering; science and engineering practices).',
    'Cambridge Primary / Lower Secondary Science curriculum framework (Biology, Chemistry, Physics, Earth and Space, Thinking and Working Scientifically).',
    'UK National Curriculum Science (by year group).',
    'UAE Ministry of Education Science standards, or another national curriculum when the book follows it.',
    'Inquiry-based learning (observe, predict, test, conclude) and STEAM.');
  else if (kind === 'social') L.push(
    'C3 Framework for Social Studies, UK National Curriculum History and Geography, or the national curriculum the book follows (for example UAE Moral, Social and Cultural Studies).');
  else if (kind === 'religion') L.push(
    'The national Islamic Education curriculum the book follows (for example UAE Ministry of Education Islamic Education standards), Qur\'an and Tajweed goals, values and manners.');
  else if (kind === 'computing') L.push(
    'ISTE Standards for Students, CSTA K-12 Computer Science Standards, Cambridge Primary Computing, UK National Curriculum Computing.');
  else if (kind === 'arts') L.push('National Core Arts Standards, UK National Curriculum Art and Design / Music, or the national curriculum the book follows.');
  else L.push('The national or international curriculum the book follows (for example Cambridge, UK National Curriculum, Common Core, UAE Ministry of Education).');
  L.push('For any subject: IB Primary Years Programme (PYP) or Middle Years Programme (MYP) approaches, and 21st-century skills (communication, collaboration, critical thinking, creativity), when the book really shows them.');
  return `Book language: ${lang.name}${lang.code !== 'en' ? ` (${lang.native})` : ''}. Subject type: ${kind}${grade ? `. Grade: ${grade}` : ''}.\n`
    + 'FRAMEWORKS TO COMPARE THE BOOK WITH (name only the ones the units and lessons really match, say which units show it, and estimate the level where the framework has levels):\n'
    + L.map((x) => `- ${x}`).join('\n');
}
