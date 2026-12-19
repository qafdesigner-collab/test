import { createApp, login, ownerPool } from './helpers';

describe('Book-page games: puzzle, matching and memory', () => {
  let app: any; let teacher: any; let student1: any; let editor: any; let part1: string; let kg: string; const made: string[] = [];
  const o = ownerPool();
  beforeAll(async () => {
    app = await createApp();
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); student1 = await login(app, 'student1', 'Student@123', 'SUN01');
    editor = await login(app, 'editor', 'Admin@12345');
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    part1 = (await teacher.get(`/api/reader/editions/${ed}`)).body.components[0].id;
    kg = (await o.query(`SELECT c.id FROM classes c JOIN schools s ON s.id = c.school_id JOIN enrolments e ON e.class_id = c.id JOIN users u ON u.id = e.student_id
      WHERE s.code = 'SUN01' AND u.username = 'student1' LIMIT 1`)).rows[0].id;
  });
  afterAll(async () => {
    await o.query(`DELETE FROM page_work WHERE hotspot_id = ANY($1::uuid[])`, [made]); await o.query(`DELETE FROM page_hotspots WHERE id = ANY($1::uuid[])`, [made]);
    await o.query(`DELETE FROM notifications WHERE kind = 'BOOK_TASK'`); await o.end();
    await app.close();
  });
  const box = { page: 4, x: 0.1, y: 0.3, w: 0.6, h: 0.4 };
  const add = async (d: any) => { const r = await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, classIds: [kg], ...d }); if (r.status === 201) made.push(r.body.id); return r; };

  it('a teacher makes a puzzle from part of the page; the child plays it and the result reaches the teacher', async () => {
    const p = await add({ kind: 'PUZZLE', title: 'Put the farm back together', data: { shape: 'JIGSAW', level: 9, hint: false, junk: 'x' } });
    expect(p.status).toBe(201);
    const h = (await student1.get(`/api/reader/components/${part1}/hotspots`)).body.find((x: any) => x.id === p.body.id);
    expect(h).toMatchObject({ kind: 'PUZZLE', data: { shape: 'JIGSAW', level: 4, hint: false } }); // the level is kept in range, unknown settings dropped
    expect(h.data.junk).toBeUndefined();
    // a game sends a result, not a picture
    expect((await student1.post(`/api/reader/hotspots/${p.body.id}/work`).send({})).status).toBe(400);
    const w = await student1.post(`/api/reader/hotspots/${p.body.id}/work`).send({ result: { done: true, placed: 16, pieces: 16, wrong: 2, seconds: 95, evil: '<b>' }, stars: 3 });
    expect(w.status).toBe(201);
    expect((await student1.get(`/api/reader/hotspots/${p.body.id}/my-work`)).body).toMatchObject({ stars: 3, result: { done: true, pieces: 16, seconds: 95 } });
    expect((await student1.get(`/api/reader/hotspots/${p.body.id}/my-work`)).body.result.evil).toBeUndefined();
    const work = (await teacher.get('/api/reader/work')).body.find((x: any) => x.id === w.body.id);
    expect(work).toMatchObject({ kind: 'PUZZLE', element: 'Put the farm back together', result: { done: true, pieces: 16 }, hasImage: false });
    expect((await student1.get('/api/reader/my-work')).body.find((x: any) => x.id === w.body.id)).toMatchObject({ kind: 'PUZZLE', result: { done: true } });
    // the teacher answers as for any other book work
    expect((await teacher.patch(`/api/reader/work/${w.body.id}`).send({ verdict: 'OK', comment: 'Super!' })).status).toBe(200);
  });

  it('matching needs at least two pairs; cards can be words, emoji or a picture cut from the page', async () => {
    expect((await add({ kind: 'MATCH', data: { pairs: [{ a: { t: '🐄 Cow' }, b: { t: 'Calf' } }] } })).status).toBe(400);
    expect((await add({ kind: 'MATCH', data: { pairs: [{ a: { t: 'Cow' } }, { a: { t: 'Hen' } }] } })).status).toBe(400); // a matching card needs its answer
    const m = await add({ kind: 'MATCH', title: 'Match each animal to its baby', data: {
      pairs: [{ a: { t: '🐄 Cow' }, b: { t: 'Calf' } }, { a: { t: '🐔 Hen' }, b: { t: 'Chick' } }, { a: { p: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, b: { t: 'Lamb' } }, { a: { t: '' }, b: { t: 'nothing' } }],
      extras: ['Puppy', '', 'Kitten'] } });
    expect(m.status).toBe(201);
    const h = (await student1.get(`/api/reader/components/${part1}/hotspots`)).body.find((x: any) => x.id === m.body.id);
    expect(h.data.pairs).toHaveLength(3); // the empty row is dropped
    expect(h.data.pairs[2].a.p).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
    expect(h.data.extras).toEqual(['Puppy', 'Kitten']);
    const w = await student1.post(`/api/reader/hotspots/${m.body.id}/work`).send({ result: { done: false, right: 2, total: 3, tries: 1, seconds: 40 } });
    expect(w.status).toBe(201);
  });

  it('a memory pair can be the same card twice; the publisher can add games too', async () => {
    const r = await add({ kind: 'MEMORY', title: 'Find the animal pairs', data: { pairs: [{ a: { t: '🐐 Goat' } }, { a: { t: '🦆 Duck' }, b: { t: 'Duckling' } }] } });
    expect(r.status).toBe(201);
    const h = (await student1.get(`/api/reader/components/${part1}/hotspots`)).body.find((x: any) => x.id === r.body.id);
    expect(h.data.pairs).toEqual([{ a: { t: '🐐 Goat' } }, { a: { t: '🦆 Duck' }, b: { t: 'Duckling' } }]);
    const pub = await editor.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, page: 5, kind: 'PUZZLE', data: { shape: 'ROUND', level: 2 } });
    expect(pub.status).toBe(201); made.push(pub.body.id);
    expect((await student1.post(`/api/reader/hotspots/${pub.body.id}/work`).send({ result: { done: true, pieces: 6, placed: 6 }, stars: 2 })).status).toBe(201);
  });
});
