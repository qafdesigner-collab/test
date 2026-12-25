/* Story library: the publisher uploads a story with resources and gives it to a school; the school turns it on
   for a grade; the teacher assigns it; the student watches it; files open only for those who may see the story. */
import { INestApplication } from '@nestjs/common';
import * as zlib from 'zlib';
import { createApp, login, ownerPool } from './helpers';

/** Minimal zip writer (stored, no compression) for test fixtures. */
function makeZip(files: Record<string, string | Buffer>) {
  const parts: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const nameBuf = Buffer.from(name); const crc = (zlib as any).crc32(data) >>> 0;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    parts.push(local, nameBuf, data); central.push(cen, nameBuf); offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}


let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app?.close(); });

async function upload(agent: any, name: string, buf: Buffer) {
  const st = (await agent.post('/api/uploads').send({ name, size: buf.length, key: `${name}|${buf.length}|${Math.random()}` }).expect(201)).body;
  await agent.put(`/api/uploads/${st.id}/0`).set('Content-Type', 'application/octet-stream').send(buf).expect(200);
  return st.id as string;
}
const mp4 = (n: number) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(200 + n, n)]);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe('Story library', () => {
  it('goes from the publisher to the school, the teacher and the student', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const student = await login(app, 'student1', 'Student@123', 'SUN01');

    // the student's class (taught by teacher1) and its grade
    const pool = ownerPool();
    const { rows: [cls] } = await pool.query(`SELECT c.id, c.grade_id FROM classes c JOIN enrolments e ON e.class_id = c.id JOIN users u ON u.id = e.student_id
      JOIN class_teachers t ON t.class_id = c.id JOIN users tu ON tu.id = t.user_id WHERE u.username = 'student1' AND tu.username = 'teacher1' AND c.grade_id IS NOT NULL LIMIT 1`);
    const { rows: [sun] } = await pool.query(`SELECT id FROM schools WHERE code = 'SUN01'`);
    const { rows: [otherGrade] } = await pool.query(`SELECT id FROM grades WHERE id <> $1 LIMIT 1`, [cls.grade_id]);
    await pool.end();
    expect(cls).toBeTruthy();

    // 1. the publisher makes the story: details, the story video, a worksheet and a teachers-only guide
    let s = (await admin.post('/api/publishing/stories').send({ title: 'Camel in the Desert', language: 'Arabic', level: 'Level 1', tags: ['Animals'], emoji: '🐫' }).expect(201)).body;
    expect(s).toMatchObject({ title: 'Camel in the Desert', published: false, resources: 0 });
    await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: true }).expect(400); // no story file yet
    await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'camel.mp4', mp4(1)), main: true }).expect(201);
    await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'Worksheet camel.pdf', pdf) }).expect(201);
    const guide = (await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'guide.mp4', mp4(2)), title: 'Teacher guide', audience: 'TEACHER' }).expect(201)).body;
    s = (await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: true }).expect(200)).body;
    expect(s.resourcesList.map((r: any) => [r.title, r.isMain, r.audience])).toEqual([['Story', true, 'ALL'], ['Worksheet camel', false, 'ALL'], ['Teacher guide', false, 'TEACHER']]);
    const mainAsset = s.resourcesList[0].assetId;

    // not given to any school yet: the school does not see it, and its files do not open
    expect((await principal.get('/api/school/stories').expect(200)).body.find((x: any) => x.id === s.id)).toBeUndefined();
    await student.get(`/api/assets/${mainAsset}/link`).expect(403);

    // 2. given to SUN01 for the class's grade only
    s = (await admin.put(`/api/publishing/stories/${s.id}/access`).send({ allSchools: false, gradeIds: [], schools: [{ schoolId: sun.id, gradeIds: [cls.grade_id] }] }).expect(200)).body;
    expect(s.access).toHaveLength(1);
    const offered = (await principal.get('/api/school/stories').expect(200)).body.find((x: any) => x.id === s.id);
    expect(offered.allowedGrades.map((g: any) => g.id)).toEqual([cls.grade_id]);
    expect(offered.on).toEqual([]);
    // not yet turned on: teachers and students don't see it
    expect((await student.get('/api/student/stories').expect(200)).body).toEqual([]);
    await student.get(`/api/stories/${s.id}`).expect(404);

    // 3. the school turns it on for the grade (another grade is refused)
    if (otherGrade) await principal.put(`/api/school/stories/${s.id}`).send({ grades: [{ gradeId: otherGrade.id, classIds: [] }] }).expect(400);
    await principal.put(`/api/school/stories/${s.id}`).send({ grades: [{ gradeId: cls.grade_id, classIds: [cls.id] }] }).expect(200);
    await teacher.put(`/api/school/stories/${s.id}`).send({ grades: [] }).expect(403);

    // 4. the teacher sees it for the class, opens the teachers-only guide, and assigns it
    const tl = (await teacher.get('/api/teacher/stories').expect(200)).body;
    const myClass = tl.find((c: any) => c.id === cls.id);
    expect(myClass.stories.map((x: any) => x.id)).toContain(s.id);
    await teacher.get(`/api/assets/${guide.assetId}/link`).expect(200);
    await teacher.post(`/api/teacher/stories/${s.id}/assign`).send({ classId: cls.id, dueAt: new Date(Date.now() + 3 * 86400_000).toISOString() }).expect(201);

    // 5. the student: on the shelf, assigned; the story opens, the teachers-only guide does not
    const shelf = (await student.get('/api/student/stories').expect(200)).body;
    expect(shelf).toHaveLength(1); expect(shelf[0]).toMatchObject({ id: s.id, assigned: true, percent: 0 });
    const v = (await student.get(`/api/stories/${s.id}`).expect(200)).body;
    expect(v.main).toMatchObject({ ext: 'mp4' });
    expect(v.resourcesList.map((r: any) => r.title)).toEqual(['Worksheet camel']);
    await student.get(`/api/assets/${mainAsset}/link`).expect(200);
    await student.get(`/api/assets/${guide.assetId}/link`).expect(403);
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 40 }).expect(201);
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 20 }).expect(201); // never goes back
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 95 }).expect(201);
    const res = (await teacher.get(`/api/teacher/stories/${s.id}/results?classId=${cls.id}`).expect(200)).body;
    const me = res.find((r: any) => r.percent === 95);
    expect(me.finishedAt).toBeTruthy();

    // 6. the publisher unpublishes it: gone for the school and the student
    await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: false }).expect(200);
    expect((await student.get('/api/student/stories').expect(200)).body).toEqual([]);
    await student.get(`/api/assets/${mainAsset}/link`).expect(403);
    // schools cannot change the library
    await principal.post('/api/publishing/stories').send({ title: 'Nope' }).expect(403);
    await admin.delete(`/api/publishing/stories/${s.id}`).expect(200);
  });

  it('imports a whole story CD from one zip: stories, their resources and covers; menus and buttons are left out', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const fws = (text: string, n = 9000) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.from(text), Buffer.alloc(n)]);
    const cws = (text: string) => { const body = Buffer.concat([Buffer.from(text), Buffer.alloc(9000, 7)]); return Buffer.concat([Buffer.from('CWS'), Buffer.from([10, 0, 0, 0, 0]), zlib.deflateSync(body)]); };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const zip = makeZip({
      'Readers CD 1/menu.swf': fws('loadMovie lion_story.swf camel.swf'),
      'Readers CD 1/lion_story.swf': cws('the lion plays lion_music.mp3'),
      'Readers CD 1/lion_story.mp3': Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]),
      'Readers CD 1/lion_story.png': png,
      'Readers CD 1/lion_music.mp3': Buffer.concat([Buffer.from('ID3'), Buffer.alloc(100, 1)]),
      'Readers CD 1/camel.swf': fws('camel', 9001),
      'Readers CD 1/btn.swf': fws('x', 10),
      'Readers CD 1/autorun.exe': 'MZ....',
    });
    const id = await upload(admin, 'Readers CD 1.zip', zip);
    const r = (await admin.post('/api/publishing/stories-import').send({ uploadId: id, language: 'French', level: 'Niveau 1' }).expect(201)).body;
    expect(r.created.map((c: any) => c.title).sort()).toEqual(['Camel', 'Lion story']);
    expect(r.skipped.map((s: any) => s.file).sort()).toEqual(['Readers CD 1/btn.swf', 'Readers CD 1/menu.swf']);
    const lion = r.created.find((c: any) => c.title === 'Lion story');
    expect(lion.resources).toBe(1); expect(lion.needs).toEqual(['Readers CD 1/lion_music.mp3']);
    const s = (await admin.get(`/api/publishing/stories/${lion.id}`).expect(200)).body;
    expect(s).toMatchObject({ language: 'French', level: 'Niveau 1', published: false, tags: ['Readers CD 1'] });
    expect(s.coverUrl).toBeTruthy();
    expect(s.resourcesList.map((x: any) => [x.ext, x.isMain])).toEqual([['swf', true], ['mp3', false]]);

    // with a stories.csv only the listed SWFs are stories, with the titles given there
    const zip2 = makeZip({ 'stories.csv': 'file,title,level\nb.swf,"The Duck, and the Rain",L2\n', 'a.swf': fws('a', 9002), 'b.swf': fws('b', 9003) });
    const r2 = (await admin.post('/api/publishing/stories-import').send({ uploadId: await upload(admin, 'cd2.zip', zip2) }).expect(201)).body;
    expect(r2.created.map((c: any) => c.title)).toEqual(['The Duck, and the Rain']);
    expect(r2.skipped).toEqual([{ file: 'a.swf', reason: 'not in stories.csv' }]);

    // one story per zip: every other file in it is a resource (whatever its name); a "cover" picture is the cover;
    // a story SWF with a generic name takes the zip's name
    const zip3 = makeZip({ 'story.swf': fws('x', 9100), 'Worksheet 1.pdf': '%PDF-1.4 x', 'audio/track01.mp3': Buffer.concat([Buffer.from('ID3'), Buffer.alloc(50)]), 'Cover.png': png, 'page2.png': png });
    const r3 = (await admin.post('/api/publishing/stories-import').send({ uploadId: await upload(admin, '05_The_Thirsty_Crow.zip', zip3) }).expect(201)).body;
    expect(r3.created).toHaveLength(1);
    expect(r3.created[0]).toMatchObject({ title: 'The Thirsty Crow', resources: 3 });
    const s3 = (await admin.get(`/api/publishing/stories/${r3.created[0].id}`).expect(200)).body;
    expect(s3.coverAssetId).toBeTruthy();
    expect(s3.resourcesList.map((x: any) => x.ext).sort()).toEqual(['mp3', 'pdf', 'png', 'swf']);

    // the imported drafts are deleted together; a school cannot do it
    const ids = [...r.created, ...r2.created, ...r3.created].map((c: any) => c.id);
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    await principal.post('/api/publishing/stories-delete').send({ ids }).expect(403);
    expect((await admin.post('/api/publishing/stories-delete').send({ ids }).expect(201)).body).toEqual({ deleted: ids.length });
    await admin.get(`/api/publishing/stories/${ids[0]}`).expect(404);
  });
  it('keeps an Adobe AIR story app whole: one story, its pages in order, its icon as the cover; the desktop start screen is left out', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const fws = (text: string, n = 3000) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.from(text), Buffer.alloc(n)]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const xml = `<?xml version="1.0"?><!-- <name><text xml:lang="en">English App name goes here</text></name> -->
<application xmlns="http://ns.adobe.com/air/application/50.2"><name>The Sea Fiction</name>
<initialWindow><content>The%20Sea%20Fiction.swf</content></initialWindow><icon><image128x128>SEA_Desktop.png</image128x128></icon></application>`;
    const zip = makeZip({
      'The Sea Fiction.app/META-INF/AIR/application.xml': xml,
      'The Sea Fiction.app/The Sea Fiction.swf': fws('barcode check https://example.invalid/check.php app/Learn/p8.swf', 20000),
      'The Sea Fiction.app/SEA_Desktop.png': png,
      'The Sea Fiction.app/Learn/p8.swf': fws('page 8'), 'The Sea Fiction.app/Learn/8.swf': fws('words 8'),
      'The Sea Fiction.app/Learn/p4_2.swf': fws('page 4b'), 'The Sea Fiction.app/Learn/p4_1.swf': fws('page 4a'),
      'The Sea Fiction.app/Learn/Logo.swf': fws('logo'), 'The Sea Fiction.app/Learn/Workbook.swf': fws('workbook'), 'The Sea Fiction.app/Learn/End.swf': fws('end'),
      'The Sea Fiction.app/Learn/bg.swf': fws('', 20), 'The Sea Fiction.app/The Sea Fiction.exe': 'MZ', 'The Sea Fiction.app/Adobe AIR/Versions/1.0/Adobe AIR.dll': 'MZ',
    });
    const r = (await admin.post('/api/publishing/stories-import').send({ uploadId: await upload(admin, 'The Sea Fiction.app.zip', zip) }).expect(201)).body;
    expect(r.created).toHaveLength(1);
    expect(r.created[0]).toMatchObject({ title: 'The Sea Fiction', pages: 7 });
    const s = (await admin.get(`/api/publishing/stories/${r.created[0].id}`).expect(200)).body;
    expect(s.coverAssetId).toBeTruthy();
    expect(s.mainExt).toBe('app');
    const main = s.resourcesList.find((x: any) => x.isMain);
    expect(main).toMatchObject({ ext: 'app', fileCount: 9 });
    const play = (await admin.get(`/api/story-resources/${main.id}/play`).expect(200)).body;
    expect(play.pages.map((p: any) => p.label)).toEqual(['Start', 'Page 4 · part 1', 'Page 4 · part 2', 'Page 8', 'Page 8 · activity', 'Workbook', 'The end']);
    expect(play.start).toBe(0);
    // the pages come from the package (played in the platform's frame); the desktop start screen is not stored
    const bin = (res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
    const page = await admin.get(play.pages[3].url).set('sec-fetch-dest', 'empty').buffer(true).parse(bin).expect(200);
    expect((page.body as Buffer).toString('latin1')).toContain('page 8');
    await admin.get(play.url.replace(/[^/]+$/, '').replace(/Learn\/$/, '') + encodeURIComponent('The Sea Fiction.swf')).set('sec-fetch-dest', 'empty').expect(404);
    // a student sees nothing of a draft
    const student = await login(app, 'student1', 'Student@123', 'SUN01');
    await student.get(`/api/story-resources/${main.id}/play`).expect(404);
    expect((await admin.post('/api/publishing/stories-delete').send({ ids: [s.id] }).expect(201)).body).toEqual({ deleted: 1 });
    const owner = ownerPool();
    expect((await owner.query('SELECT count(*)::int AS n FROM flipbooks WHERE story_id = $1', [s.id])).rows[0].n).toBe(0);
    await owner.end();
  });
  it('takes a zip for one story: a story in parts (units) becomes a pack in levels; a zip of resources adds them all', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const fws = (text: string, n = 3000) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.from(text), Buffer.alloc(n)]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const s = (await admin.post('/api/publishing/stories').send({ title: 'The Camel and the Well' }).expect(201)).body;
    // first an ordinary story file, then the zip replaces it (the old file stays as a resource, named after its file)
    await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'camel.mp4', mp4(3)), main: true }).expect(201);
    const zip = makeZip({
      'Unit 2/Part 1.swf': fws('u2p1'), 'Unit 1/Part 2.swf': fws('u1p2'), 'Unit 1/Part 1.swf': fws('u1p1'), 'Unit 10/Part 1.swf': fws('u10p1'),
      'Unit 1/sounds.xml': '<x/>', 'Unit 1/Worksheet Unit 1.pdf': '%PDF-1.4 x', 'cover.png': png,
    });
    const r = (await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'Camel parts.zip', zip), main: true }).expect(201)).body;
    expect(r).toEqual({ pages: 4, resources: 1, levels: 3, items: 5 });
    let st = (await admin.get(`/api/publishing/stories/${s.id}`).expect(200)).body;
    expect(st.mainExt).toBe('pack');
    expect(st.coverAssetId).toBeTruthy();
    expect(st.levels.map((l: any) => l.title)).toEqual(['Unit 1', 'Unit 2', 'Unit 10']);
    expect(st.resourcesList.filter((x: any) => x.level == null).map((x: any) => [x.title, x.isMain])).toEqual([['Story', true], ['camel', false]]);
    const pk = (await admin.get(`/api/stories/${s.id}/pack`).expect(200)).body;
    expect(pk.levels.map((l: any) => l.items.map((i: any) => `${i.section}:${i.title}`))).toEqual([
      ['STORY:Part 1', 'STORY:Part 2', 'WORKSHEET:Worksheet Unit 1'], ['STORY:Part 1'], ['STORY:Part 1']]);
    // a new zip replaces the pack: the old package and levels are removed, not left behind
    const zip2 = makeZip({ 'a/1.swf': fws('one'), 'a/2.swf': fws('two') });
    expect((await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'again.zip', zip2), main: true }).expect(201)).body).toEqual({ pages: 2, resources: 0, levels: 1, items: 2 });
    const owner = ownerPool();
    expect((await owner.query('SELECT count(*)::int AS n FROM flipbooks WHERE story_id = $1', [s.id])).rows[0].n).toBe(1);
    const pk2 = (await admin.get(`/api/stories/${s.id}/pack`).expect(200)).body;
    expect(pk2.levels.map((l: any) => [l.title, l.items.map((i: any) => i.title)])).toEqual([['Level 1', ['Part 1', 'Part 2']]]);
    st = (await admin.get(`/api/publishing/stories/${s.id}`).expect(200)).body;
    // a zip as resources: every file in it
    const zip3 = makeZip({ 'Unit 1/Worksheet.pdf': '%PDF-1.4 y', 'Unit 1/song.mp3': Buffer.concat([Buffer.from('ID3'), Buffer.alloc(50)]), 'picture.png': png });
    expect((await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'extras.zip', zip3), audience: 'TEACHER' }).expect(201)).body).toEqual({ resources: 3 });
    st = (await admin.get(`/api/publishing/stories/${s.id}`).expect(200)).body;
    expect(st.resourcesList.filter((x: any) => x.audience === 'TEACHER').map((x: any) => x.title)).toEqual(['picture', 'Unit 1 · song', 'Unit 1 · Worksheet']);
    // a zip with no story in it says so
    const bad = await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'notes.zip', makeZip({ 'notes.txt': 'hello' })), main: true }).expect(400);
    expect(bad.body.message).toMatch(/No story was found/);
    await admin.delete(`/api/publishing/stories/${s.id}`).expect(200);
    expect((await owner.query('SELECT count(*)::int AS n FROM flipbooks WHERE story_id = $1', [s.id])).rows[0].n).toBe(0);
    await owner.end();
  });
  it('makes a story pack: levels from the unit folders, sections from the names; the teacher sets when each level opens', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const student = await login(app, 'student1', 'Student@123', 'SUN01');
    const pool = ownerPool();
    const { rows: [cls] } = await pool.query(`SELECT c.id, c.grade_id FROM classes c JOIN enrolments e ON e.class_id = c.id JOIN users u ON u.id = e.student_id
      JOIN class_teachers t ON t.class_id = c.id JOIN users tu ON tu.id = t.user_id WHERE u.username = 'student1' AND tu.username = 'teacher1' AND c.grade_id IS NOT NULL LIMIT 1`);
    const fws = (text: string, n = 3000) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.from(text), Buffer.alloc(n)]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const zip = makeZip({
      'Jungle/Logo.swf': fws('logo'), 'Jungle/Menu.swf': fws('menu part 1.swf puzzle.swf'), 'Jungle/End.swf': fws('the end'), 'Jungle/cover.png': png,
      'Jungle/Unit 1/Part 1.swf': fws('u1 part one'), 'Jungle/Unit 1/Part 2.swf': fws('u1 part two'), 'Jungle/Unit 1/Puzzle.swf': fws('u1 puzzle'),
      'Jungle/Unit 1/Flashcards/animals.swf': fws('u1 cards'),
      'Jungle/Unit 2/Story.swf': fws('u2 story'), 'Jungle/Unit 2/Activity 1.swf': fws('u2 activity'), 'Jungle/Unit 2/Worksheet.pdf': '%PDF-1.4 w',
      'Jungle/Unit 2/Games/memory/index.html': '<html><body>memory game</body></html>', 'Jungle/Unit 2/Games/memory/game.js': 'var a=1;',
    });
    // one zip in "Upload many": one pack (its own logo, menu and end are left out)
    const r = (await admin.post('/api/publishing/stories-import').send({ uploadId: await upload(admin, 'Jungle_Pack.zip', zip) }).expect(201)).body;
    expect(r.created).toHaveLength(1);
    expect(r.created[0]).toMatchObject({ title: 'Jungle Pack', levels: 2, items: 8, pages: 7 });
    const id = r.created[0].id;
    let st = (await admin.get(`/api/publishing/stories/${id}`).expect(200)).body;
    expect(st.coverAssetId).toBeTruthy();
    expect(st.resourcesList.filter((x: any) => x.section === 'HIDDEN').map((x: any) => x.title).sort()).toEqual(['End', 'Logo', 'Menu']);
    let pk = (await admin.get(`/api/stories/${id}/pack`).expect(200)).body;
    expect(pk.levels.map((l: any) => [l.title, l.items.map((i: any) => `${i.section}:${i.title}`)])).toEqual([
      ['Unit 1', ['STORY:Part 1', 'STORY:Part 2', 'PUZZLE:Puzzle', 'FLASHCARD:Animals']],
      ['Unit 2', ['STORY:Story', 'ACTIVITY:Activity 1', 'GAME:Memory', 'WORKSHEET:Worksheet']]]);
    // the publisher can move an item and name a level
    const cards = pk.levels[0].items[3];
    await admin.patch(`/api/publishing/story-resources/${cards.id}`).send({ section: 'GAME', level: 2 }).expect(200);
    st = (await admin.put(`/api/publishing/stories/${id}/levels`).send({ levels: [{ n: 1, title: 'Unit 1 · The forest' }] }).expect(200)).body;
    expect(st.levels.map((l: any) => l.title)).toEqual(['Unit 1 · The forest', 'Unit 2']);
    pk = (await admin.get(`/api/stories/${id}/pack`).expect(200)).body;
    expect(pk.levels[1].items.map((i: any) => i.title)).toContain('Animals');
    // given to the school, turned on for the class
    await admin.patch(`/api/publishing/stories/${id}`).send({ published: true }).expect(200);
    await admin.put(`/api/publishing/stories/${id}/access`).send({ allSchools: true, gradeIds: [], schools: [] }).expect(200);
    await principal.put(`/api/school/stories/${id}`).send({ grades: [{ gradeId: cls.grade_id, classIds: [cls.id] }] }).expect(200);
    // the teacher: level 2 opens next week
    const week = new Date(Date.now() + 7 * 86400_000).toISOString();
    let plan = (await teacher.put(`/api/teacher/stories/${id}/plan`).send({ classId: cls.id, levels: [{ n: 2, opensAt: week }] }).expect(200)).body;
    expect(plan.levels.map((l: any) => [l.n, !!l.opensAt, l.items])).toEqual([[1, false, 3], [2, true, 5]]);
    // the student: level 1 open, level 2 locked with its date; the logo / end of the zip are not there
    pk = (await student.get(`/api/stories/${id}/pack`).expect(200)).body;
    expect(pk.levels.map((l: any) => [l.open, !!l.opensAt])).toEqual([[true, false], [false, true]]);
    expect(pk.levels.flatMap((l: any) => l.items.map((i: any) => i.title))).not.toContain('Logo');
    const [l1, l2] = pk.levels;
    await student.get(`/api/story-resources/${l2.items[0].id}/open`).expect(403);
    const sheet = l2.items.find((i: any) => i.section === 'WORKSHEET');
    await student.get(`/api/assets/${sheet.assetId}/link`).expect(403);
    const o = (await student.get(`/api/story-resources/${l1.items[0].id}/open`).expect(200)).body;
    const bin = (res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
    const page = await student.get(o.url).set('sec-fetch-dest', 'empty').buffer(true).parse(bin).expect(200);
    expect((page.body as Buffer).toString('latin1')).toContain('u1 part one');
    // the same link does not open a page of the locked level
    await student.get(o.url.replace(/Unit%201\/Part%201\.swf$/, 'Unit%202/Story.swf')).set('sec-fetch-dest', 'empty').expect(404);
    // level 2 now: as soon as level 1 is done
    plan = (await teacher.put(`/api/teacher/stories/${id}/plan`).send({ classId: cls.id, levels: [{ n: 2, afterPrevious: true }] }).expect(200)).body;
    pk = (await student.get(`/api/stories/${id}/pack`).expect(200)).body;
    expect(pk.levels[1]).toMatchObject({ open: false, waitsForPrevious: true });
    for (const it of pk.levels[0].items) await student.post(`/api/story-resources/${it.id}/done`).expect(201);
    pk = (await student.get(`/api/stories/${id}/pack`).expect(200)).body;
    expect(pk.levels.map((l: any) => [l.open, l.done, l.total])).toEqual([[true, 3, 3], [true, 0, 5]]);
    await student.get(`/api/story-resources/${pk.levels[1].items[0].id}/open`).expect(200);
    await student.get(`/api/assets/${sheet.assetId}/link`).expect(200);
    const mine = (await student.get('/api/student/stories').expect(200)).body.find((x: any) => x.id === id);
    expect(mine).toMatchObject({ mainExt: 'pack', percent: 38 });
    plan = (await teacher.get(`/api/teacher/stories/${id}/plan?classId=${cls.id}`).expect(200)).body;
    expect(plan.levels.map((l: any) => [l.started, l.finished])).toEqual([[1, 1], [0, 0]]);
    await admin.delete(`/api/publishing/stories/${id}`).expect(200);
    expect((await pool.query('SELECT count(*)::int AS n FROM story_levels WHERE story_id = $1', [id])).rows[0].n).toBe(0);
    await pool.end();
  });
});
