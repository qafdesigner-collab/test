/* Units and lessons, read carefully: the book's contents page (printed page numbers), every page a few at a time, then put together. */
import * as http from 'http';
import { AddressInfo } from 'net';
import { fromStarts, fromToc, isTocPage, tidy, tocFromText } from '../src/ai/contents';

// a book whose printed page 1 is page 3 of the file; the pages show titles only (no “Lesson 1” words)
const PAGES = [
  { page: 1, text: 'KG English Student Book\nKnowledge Gate' },
  { page: 2, text: 'Contents\nMy Family ........ 1\nHello! ........ 1\nMy Mum ........ 3\nAnimals ........ 5\nPets ........ 5\nOn the Farm ........ 7' },
  { page: 3, text: 'My Family\nHello!\nSay hello to your friends.' },
  { page: 4, text: 'Colour the family.\n2' },
  { page: 5, text: 'My Mum\nMy mum is kind.\n3' },
  { page: 6, text: 'Trace the letters.\n4' },
  { page: 7, text: 'Animals\nPets\nA cat is a pet.\n5' },
  { page: 8, text: 'Draw a pet.\n6' },
  { page: 9, text: 'On the Farm\nThe cow says moo. The hen lays eggs.\n7' },
  { page: 10, text: 'Match the animals.\n8' },
];
const TOC = { units: [
  { number: 1, title: 'My Family', page: 1, lessons: [{ number: 1, title: 'Hello!', page: 1 }, { number: 2, title: 'My Mum', page: 3 }] },
  { number: 2, title: 'Animals', page: 5, lessons: [{ number: 1, title: 'Pets', page: 5 }, { number: 2, title: 'On the Farm', page: 7 }] },
] };
const STARTS: Record<number, any[]> = {
  3: [{ kind: 'UNIT', number: 1, title: 'My Family' }, { kind: 'LESSON', number: 1, title: 'Hello!' }], 5: [{ kind: 'LESSON', number: 2, title: 'My Mum' }],
  7: [{ kind: 'UNIT', number: 2, title: 'Animals' }, { kind: 'LESSON', number: 1, title: 'Pets' }], 9: [{ kind: 'LESSON', number: 2, title: 'On the Farm' }],
};

describe('Careful reading helpers', () => {
  it('knows a contents page, reads it and turns printed page numbers into real pages', () => {
    expect(isTocPage(PAGES[1].text)).toBe(true);
    expect(PAGES.filter((p) => p.page !== 2).some((p) => isTocPage(p.text))).toBe(false);
    expect(isTocPage('2 + 3 = 5\n4 + 1 = 5\n1 + 1 = 2\n3 + 3 = 6\n5 + 2 = 7\n6 + 1 = 7\n2 + 2 = 4')).toBe(false);
    const u = tidy(fromToc(TOC.units, PAGES, 10, new Set([2])), 10);
    expect(u.map((x) => [x.title, x.page])).toEqual([['My Family', 3], ['Animals', 7]]);
    expect(u[1].lessons.map((l) => [l.title, l.page, l.pageEnd])).toEqual([['Pets', 7, 8], ['On the Farm', 9, 10]]);
    const plain = tocFromText('Contents\nUnit 1 My Family ..... 1\nLesson 1 Hello ..... 1\nUnit 2 Animals ..... 5\nLesson 1 Pets ..... 5', 'Book');
    expect(plain.map((x) => [x.number, x.title, x.page, x.lessons.length])).toEqual([[1, 'My Family', 1, 1], [2, 'Animals', 5, 1]]);
    const s = fromStarts([{ page: 5, kind: 'LESSON', title: 'My Mum' }, { page: 3, kind: 'UNIT', number: 1, title: 'My Family' }, { page: 3, kind: 'LESSON', title: 'Hello!' }], 'Book');
    expect(s).toEqual([{ number: 1, title: 'My Family', page: 3, lessons: [{ number: 1, title: 'Hello!', page: 3 }, { number: 2, title: 'My Mum', page: 5 }] }]);
  });
});

const calls: { system: string; user: string }[] = [];
let finalReply: any = { units: [] };
let server: http.Server;
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) { res.end(JSON.stringify({ data: [{ id: 'test-model' }] })); return; }
      const j = JSON.parse(body); const system = j.messages[0].content; const user = j.messages[j.messages.length - 1].content; calls.push({ system, user });
      let out: any = {};
      if (/table of contents of a school book\. Reply/.test(system)) out = TOC;
      else if (/where units and lessons begin/.test(system)) out = { starts: [...user.matchAll(/=== PAGE (\d+) ===/g)].flatMap((m) => (STARTS[Number(m[1])] ?? []).map((x) => ({ ...x, page: Number(m[1]) }))) };
      else if (/final table of contents/.test(system)) out = finalReply;
      // slow, like a real AI: the steps can be seen while it reads
      setTimeout(() => res.end(JSON.stringify({ model: 'test-model', choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } })), 700);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  process.env.AI_PROVIDER = 'openai-compatible';
  process.env.AI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.AI_MODEL = 'test-model';
});
afterAll(() => server.close());

describe('Units and lessons read carefully by the AI, and replaced when wrong', () => {
  it('reads the contents page and every page, and replaces wrong units and lessons', async () => {
    const { createApp, login, ownerPool } = require('./helpers');
    const app = await createApp(); const admin = await login(app, 'admin', 'Admin@12345');
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    const comp = (await admin.post(`/api/publishing/editions/${ed}/components`).send({ type: 'WORKBOOK', title: 'Careful contents test', pageCount: 10 })).body;
    const owner = ownerPool();
    const find = async () => {
      expect((await admin.post(`/api/ai/contents/components/${comp.id}/find`)).status).toBe(201);
      let s: any; const steps = new Set<string>();
      for (let i = 0; i < 200; i++) {
        s = (await admin.get(`/api/publishing/editions/${ed}`)).body.components.find((c: any) => c.id === comp.id).contentsSuggestion;
        if (s?.step) steps.add(s.step);
        if (s && !s.running) break; await new Promise((r) => setTimeout(r, 120));
      }
      return { s, steps };
    };
    try {
      for (const p of PAGES) await owner.query(`INSERT INTO book_pages (publisher_id, component_id, page_number, text_content) VALUES ($1, $2, $3, $4)`, [comp.publisherId, comp.id, p.page, p.text]);
      // wrong contents made earlier: two units, the first with three lessons, one used by a lesson plan-like link (pages)
      const { rows: [u1] } = await owner.query(`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES ($1, $2, 1, 'Say hello to your friends', 0) RETURNING id`, [comp.publisherId, comp.id]);
      const { rows: [u2] } = await owner.query(`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES ($1, $2, 2, 'Colour the family', 1) RETURNING id`, [comp.publisherId, comp.id]);
      const { rows: [u3] } = await owner.query(`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES ($1, $2, 3, 'Trace the letters', 2) RETURNING id`, [comp.publisherId, comp.id]);
      const { rows: [l1] } = await owner.query(`INSERT INTO book_lessons (publisher_id, unit_id, number, title, page_start, sort) VALUES ($1, $2, 1, 'Wrong', 4, 0) RETURNING id`, [comp.publisherId, u1.id]);
      for (const [i, t] of ['Wrong 2', 'Wrong 3'].entries()) await owner.query(`INSERT INTO book_lessons (publisher_id, unit_id, number, title, sort) VALUES ($1, $2, $3, $4, $3)`, [comp.publisherId, u1.id, i + 2, t]);
      await owner.query(`INSERT INTO book_lessons (publisher_id, unit_id, number, title, sort) VALUES ($1, $2, 1, 'Wrong 4', 0)`, [comp.publisherId, u3.id]);

      // the final step answers nothing useful: the careful readings are used
      const a = await find();
      expect(a.s.source).toBe('AI'); expect(a.s.tocPages).toEqual([2]);
      expect([...a.steps]).toEqual(expect.arrayContaining(['Reading the contents page', 'Reading pages 1–10 of 10', 'Putting the units and lessons together']));
      expect(a.s.units.map((u: any) => [u.title, u.page])).toEqual([['My Family', 3], ['Animals', 7]]);
      expect(a.s.units.flatMap((u: any) => u.lessons.map((l: any) => `${l.title}:${l.page}-${l.pageEnd}`))).toEqual(['Hello!:3-4', 'My Mum:5-6', 'Pets:7-8', 'On the Farm:9-10']);
      expect(calls.some((c) => /=== PAGE 2 ===/.test(c.user))).toBe(false); // the contents page is not a place where lessons begin
      expect(calls.find((c) => /where units and lessons begin/.test(c.system))!.user).toContain('THE CONTENTS PAGE LISTS');

      // a final answer that keeps everything is used as it is
      finalReply = { units: [{ number: 1, title: 'My Family', page: 3, lessons: [{ number: 1, title: 'Hello!', page: 3 }, { number: 2, title: 'My Mum', page: 5 }] },
        { number: 2, title: 'Animals', page: 7, lessons: [{ number: 1, title: 'Pets', page: 7 }, { number: 2, title: 'On the Farm', page: 9 }] }] };
      const b = await find();
      expect(b.s.units.length).toBe(2);

      // replace: the wrong ones become the found ones, matched in order (the first lesson keeps its id), left-overs go
      const r = await admin.post(`/api/ai/contents/components/${comp.id}/apply?replace=1`);
      expect(r.status).toBe(201); expect(r.body).toMatchObject({ replaced: true, removed: 2, kept: 0 });
      const after = (await admin.get(`/api/publishing/editions/${ed}`)).body.components.find((c: any) => c.id === comp.id);
      expect(after.units.map((u: any) => `${u.number}:${u.title}`)).toEqual(['1:My Family', '2:Animals']);
      expect(after.units.map((u: any) => u.id)).toEqual([u1.id, u2.id]);
      expect(after.units[0].lessons.map((l: any) => [l.id === l1.id, l.title, l.pageStart, l.pageEnd])).toEqual([[true, 'Hello!', 3, 4], [false, 'My Mum', 5, 6]]);
      expect(after.units[1].lessons.map((l: any) => l.title)).toEqual(['Pets', 'On the Farm']);
      expect(after.contentsSuggestion.result).toMatch(/contents replaced: 2 unit\(s\), 4 lesson\(s\)/);
      const { rows } = await owner.query(`SELECT bp.page_number, l.title FROM book_pages bp LEFT JOIN book_lessons l ON l.id = bp.lesson_id WHERE bp.component_id = $1 ORDER BY 1`, [comp.id]);
      expect(rows.map((x: any) => `${x.page_number}:${x.title ?? '-'}`)).toEqual(['1:-', '2:-', '3:Hello!', '4:Hello!', '5:My Mum', '6:My Mum', '7:Pets', '8:Pets', '9:On the Farm', '10:On the Farm']);
    } finally {
      await owner.query(`DELETE FROM book_components WHERE id = $1`, [comp.id]).catch(() => undefined); await owner.end(); await app.close();
    }
  });
});
