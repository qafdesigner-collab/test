/* Sales → Book guide: facts about any book, questions answered by the AI from them, and a complete introduction. */
import * as http from 'http';
import { AddressInfo } from 'net';
import { BANNED_RULE } from '../src/common/banned-content';

const calls: any[] = [];
let server: http.Server;
const intro = {
  tagline: 'Joyful English for young learners', overview: 'A complete English course.', author: 'Ayesha Khan', series: 'Knowledge Gate English',
  audience: 'KG children aged 4–5', approach: 'Phonics first, play-based.', standards: [{ name: 'Early Years Foundation Stage', detail: 'Communication and language', fromBook: true }, { name: 'Made-up Standard', detail: '', fromBook: false }],
  skills: ['Listening', 'Speaking'], features: ['Songs', 'Stickers'], teacherSupport: 'Teacher guide with lesson plans.', assessment: 'Unit checks.', digital: 'Reader and games.',
  whyChoose: ['Children love it'], unitHighlights: [{ unit: 'Unit 1', summary: 'Letters A–E' }], extra: 'dropped',
};

const about = { author: 'Ayesha Khan', introduction: 'A joyful English course.\nIt teaches reading step by step.', learning: ['Read short words', 'Speak with confidence'],
  standards: [{ name: 'Early Years Foundation Stage', detail: 'Communication', fromBook: true }, { name: 'Guessed Standard', detail: '', fromBook: false }], skills: ['Phonics'] };

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) { res.end(JSON.stringify({ data: [{ id: 'test-model' }] })); return; }
      const j = JSON.parse(body); calls.push(j);
      const user = String(j.messages[j.messages.length - 1]?.content ?? '');
      const aboutJ = /"native"/.test(user) ? { ...about, level: 'CEFR A1', native: { introduction: 'Un cours joyeux.', learning: ['Lire des mots courts'], skills: ['Lecture'], standards: [{ name: 'CECRL A1', detail: 'Unités 1 à 4' }], level: 'CECRL A1' } } : about;
      const content = j.response_format && /About this book/.test(j.messages[0].content) ? JSON.stringify(aboutJ) : j.response_format ? JSON.stringify(intro) : 'The author is Ayesha Khan (title page).';
      res.end(JSON.stringify({ model: 'test-model', choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  process.env.AI_PROVIDER = 'openai-compatible';
  process.env.AI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.AI_MODEL = 'test-model';
});
afterAll(() => server.close());

describe('Sales → Book guide', () => {
  let app: any; let admin: any; let sales: any; let teacher: any; let book: any;
  beforeAll(async () => {
    const { createApp, login } = require('./helpers');
    app = await createApp();
    admin = await login(app, 'admin', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const un = `guide${Date.now() % 1e6}`;
    const add = (await admin.post('/api/admin/team').send({ displayName: 'Guide Sales', username: un, role: 'PUBLISHER_SALES' })).body;
    sales = await login(app, un, add.password);
  });
  afterAll(async () => { await app.close(); });

  it('lists every book and shows its facts: parts, scope and sequence, totals', async () => {
    expect((await teacher.get('/api/guide/books')).status).toBe(403);
    const books = (await sales.get('/api/guide/books')).body;
    book = books.find((b: any) => b.title === 'KG English'); expect(book).toBeTruthy();
    const r = await sales.get(`/api/guide/books/${book.id}`);
    expect(r.status).toBe(200);
    const f = r.body.facts;
    expect(f.book).toMatchObject({ title: 'KG English' });
    expect(f.parts.length).toBeGreaterThan(0); expect(f.parts[0].label).toBeTruthy();
    expect(f.scope[0].units[0]).toMatchObject({ number: expect.any(Number), title: expect.any(String) });
    expect(f.totals.units).toBeGreaterThan(0);
    expect(r.body).toMatchObject({ intro: null, aiLive: true });
    // for the pictures of the pages in the presentation: which parts have a PDF, and the scope knows its part
    expect(f.scope[0].partId).toBe(f.parts.find((p: any) => p.title === f.scope[0].part).id);
    const withPdf = f.parts.find((p: any) => p.hasPdf === true);
    expect(withPdf).toBeTruthy();
    const link = await sales.get(`/api/reader/components/${withPdf.id}/pdf`);
    expect(link.status).toBe(200); expect(link.body.url).toBeTruthy();
  });

  it('answers a question from the book facts and pages, never inventing', async () => {
    const r = await sales.post(`/api/guide/books/${book.id}/ask`).send({ question: 'Who is the author of this book?', history: [{ role: 'user', text: 'hi' }] });
    expect(r.status).toBe(200); expect(r.body.text).toMatch(/Ayesha Khan/);
    const sent = calls[calls.length - 1].messages;
    expect(sent[0].content).toMatch(/Never invent/); expect(sent[0].content).toContain(BANNED_RULE); // the publisher's content rule travels too
    expect(sent[1].content).toMatch(/WHAT IS IN THE PACKAGE/); expect(sent[1].content).toMatch(/SCOPE AND SEQUENCE/);
    expect(sent[1].content).toMatch(/Who is the author/);
  });

  it('writes a complete introduction, keeps only known fields, saves it for next time', async () => {
    const r = await sales.post(`/api/guide/books/${book.id}/introduction`);
    expect(r.status).toBe(200);
    expect(r.body.intro).toMatchObject({ author: 'Ayesha Khan', standards: [{ name: 'Early Years Foundation Stage', fromBook: true }, { name: 'Made-up Standard', fromBook: false }] });
    expect(r.body.intro.extra).toBeUndefined();
    expect(calls[calls.length - 1].response_format).toEqual({ type: 'json_object' });
    const again = (await admin.get(`/api/guide/books/${book.id}`)).body;
    expect(again.intro.tagline).toBe(intro.tagline); expect(again.madeBy).toBe('Guide Sales');
    expect((await sales.get('/api/guide/books')).body.find((b: any) => b.id === book.id).introAt).toBeTruthy();
  });

  it('"About this book": the AI drafts it, admins and editors save it, readers see it on the book\'s start screen', async () => {
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    expect((await teacher.get(`/api/reader/editions/${ed}`)).body.about).toBeNull();
    expect((await sales.post(`/api/guide/books/${book.id}/about/draft`)).status).toBe(403);
    const d = await admin.post(`/api/guide/books/${book.id}/about/draft`);
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ author: 'Ayesha Khan', learning: ['Read short words', 'Speak with confidence'], skills: ['Phonics'], suggested: ['Guessed Standard'], show: true });
    expect(calls[calls.length - 1].messages[0].content).toContain(BANNED_RULE);
    expect((await sales.put(`/api/guide/books/${book.id}/about`).send(d.body)).status).toBe(403);
    const { suggested: _s, ...body } = d.body;
    const saved = await admin.put(`/api/guide/books/${book.id}/about`).send({ ...body, standards: body.standards.filter((x: any) => x.name !== 'Guessed Standard') });
    expect(saved.status).toBe(200);
    const r = (await teacher.get(`/api/reader/editions/${ed}`)).body.about;
    expect(r).toMatchObject({ show: true, author: 'Ayesha Khan', standards: [{ name: 'Early Years Foundation Stage', detail: 'Communication' }], showScope: true });
    expect((await sales.get(`/api/guide/books/${book.id}`)).body.about.author).toBe('Ayesha Khan');
    // hidden: readers no longer see it
    expect((await admin.put(`/api/guide/books/${book.id}/about`).send({ ...body, show: false })).status).toBe(200);
    expect((await teacher.get(`/api/reader/editions/${ed}`)).body.about).toBeNull();
    await admin.put(`/api/guide/books/${book.id}/about`).send({ show: false });
  });

  it('knows the book\'s language and the standards to compare it with; a book in another language gets English and its own language', async () => {
    const g = (await sales.get(`/api/guide/books/${book.id}`)).body;
    expect(g.facts.language).toMatchObject({ code: 'en', name: 'English' }); expect(g.facts.kind).toBe('language');
    await sales.post(`/api/guide/books/${book.id}/ask`).send({ question: 'Which standards does it follow?' });
    const askSys = calls[calls.length - 1].messages[0].content;
    expect(askSys).toMatch(/Cambridge English/); expect(askSys).toMatch(/written in English/);
    // the editor says the book is in French: the AI reads it as French, compares it with French frameworks and writes both languages
    const d = await admin.post(`/api/guide/books/${book.id}/about/draft`).send({ language: 'fr' });
    expect(d.status).toBe(200);
    const user = calls[calls.length - 1].messages[1].content;
    expect(user).toMatch(/DELF Prim/); expect(user).toMatch(/written in French \(Français\)/); expect(user).toContain('"native"');
    expect(d.body).toMatchObject({ language: 'fr', level: 'CEFR A1', native: { lang: 'fr', name: 'French', native: 'Français', rtl: false, introduction: 'Un cours joyeux.', author: 'Ayesha Khan', level: 'CECRL A1' } });
    const { suggested: _s, ...body } = d.body;
    expect((await admin.put(`/api/guide/books/${book.id}/about`).send(body)).status).toBe(200);
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    const r = (await teacher.get(`/api/reader/editions/${ed}`)).body.about;
    expect(r).toMatchObject({ language: 'fr', level: 'CEFR A1', native: { lang: 'fr', learning: ['Lire des mots courts'], standards: [{ name: 'CECRL A1', detail: 'Unités 1 à 4' }] } });
    // an English draft has no second language
    const en = await admin.post(`/api/guide/books/${book.id}/about/draft`).send({});
    expect(en.body).toMatchObject({ language: 'en', native: null });
    expect(calls[calls.length - 1].messages[1].content).not.toContain('"native"');
    await admin.put(`/api/guide/books/${book.id}/about`).send({ show: false });
  });
});
