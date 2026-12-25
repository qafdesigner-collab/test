import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as zlib from 'zlib';
import { createApp, login } from './helpers';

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

describe('Flipbooks (HTML zip and Flash/SWF)', () => {
  let app: INestApplication; let admin: any; let teacher: any; let comp: string;
  beforeAll(async () => {
    app = await createApp();
    admin = await login(app, 'admin', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    comp = (await admin.get(`/api/publishing/editions/${ed}`)).body.components[0].id;
  });
  afterAll(async () => { await app.close(); });
  const http = () => request(app.getHttpServer());

  it('extracts an HTML flipbook, opens index.html and serves it sandboxed to licensed readers only', async () => {
    const zip = makeZip({
      'MyBook/index.html': '<html><head><title>Flip</title></head><body>FLIPBOOK HOME <script src="js/app.js"></script></body></html>',
      'MyBook/js/app.js': 'console.log("flip")', 'MyBook/files/page1.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      'MyBook/other.html': '<p>other</p>', 'MyBook/upload.php': '<?php system($_GET[1]);', '__MACOSX/._index.html': 'x',
    });
    const up = await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', zip, 'mybook.zip');
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({ kind: 'HTML', entry: 'MyBook/index.html', fileCount: 4, skippedFiles: 2 });
    expect((await teacher.post(`/api/publishing/components/${comp}/flipbook`).attach('file', zip, 'x.zip')).status).toBe(403);
    const link = (await teacher.get(`/api/reader/components/${comp}/flipbook`)).body;
    expect(link.url).toMatch(/^\/api\/flip\/[\w-]+\.[\w-]+\/MyBook\/index\.html$/);
    // the reader's own frame (signed in as the teacher) opens it
    const page = await teacher.get(link.url).set('Sec-Fetch-Dest', 'iframe');
    expect(page.status).toBe(200);
    // the same link copied into another browser (no sign-in) goes to the login page…
    const copied = await http().get(link.url).set('Sec-Fetch-Dest', 'document');
    expect(copied.status).toBe(302); expect(copied.headers.location).toMatch(/^\/login/);
    // …and nobody else's account can use it
    const other = await login(app, 'student1', 'Student@123', 'SUN01');
    expect((await other.get(link.url).set('Sec-Fetch-Dest', 'iframe')).status).toBe(401);
    expect(page.text).toContain('FLIPBOOK HOME');
    // the page reporter tells the reader which page is open (for Ask Owl), placed before </body>
    expect(page.text).toMatch(/kgFlipPages[\s\S]*<\/script><\/body>/);
    expect(page.headers['content-security-policy']).toMatch(/^sandbox allow-scripts/);
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(page.headers['x-frame-options']).toBeUndefined();
    const base = link.url.replace(/MyBook\/index\.html$/, '');
    const js = await http().get(base + 'MyBook/js/app.js');
    expect([js.status, js.headers['content-type']]).toEqual([200, 'text/javascript; charset=utf-8']);
    expect((await http().get(base + 'MyBook/upload.php')).status).toBe(404);
    expect((await http().get(base + 'MyBook/%2e%2e/MyBook/index.html')).status).toBe(404);
    expect((await http().get(link.url.replace(/\.([\w-]{5})/, '.AAAAA'))).status).toBe(404); // tampered signature
    // a brand-new student without a book licence is refused
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const [u] = (await principal.post('/api/school/users').send({ role: 'STUDENT', users: [{ displayName: 'No Licence Kid', password: 'Kid@12345' }] })).body;
    const kid = await login(app, u.username, 'Kid@12345', 'SUN01');
    expect((await kid.get(`/api/reader/components/${comp}/flipbook`)).status).toBe(403);
  });

  it('refuses unsafe zips and zips without index.html', async () => {
    const evil = makeZip({ '../escape.html': 'x', 'index.html': 'ok' });
    expect((await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', evil, 'evil.zip')).body.message).toMatch(/Unsafe path/);
    const noIndex = makeZip({ 'a.html': '1', 'b.html': '2', 'img/x.png': 'p' });
    expect((await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', noIndex, 'n.zip')).body.message).toMatch(/index\.html/);
    expect((await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', Buffer.from('hello'), 'x.txt')).status).toBe(400);
  });

  it('plays a Flash (SWF) flipbook with Ruffle, replacing the previous flipbook', async () => {
    const swf = Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.alloc(22)]);
    const up = await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', swf, 'Grade 1 Book.swf');
    expect(up.body).toMatchObject({ kind: 'SWF', entry: 'Grade_1_Book.swf', fileCount: 1 });
    const link = (await teacher.get(`/api/reader/components/${comp}/flipbook`)).body;
    expect(link.kind).toBe('SWF');
    const page = await http().get(link.url).set('Sec-Fetch-Dest', 'iframe'); // opened in the reader's frame: the player page
    expect(page.headers['content-type']).toMatch(/text\/html/);
    // the player comes from one fixed, versioned address (kept by the browser), not from inside the signed link
    const rv = page.text.match(/src="(\/api\/ruffle\/v[^"]+\/)ruffle\.js"/)![1];
    const r1 = await http().get(rv + 'ruffle.js').set('Accept-Encoding', 'identity');
    expect([r1.status, r1.headers['cache-control'], r1.headers['access-control-allow-origin']]).toEqual([200, 'public, max-age=31536000, immutable', '*']);
    expect(page.text).toContain('id="kgload"'); // loading animation
    expect(link.url).toBe((await teacher.get(`/api/reader/components/${comp}/flipbook`)).body.url); // same link again: the browser's cache works
    expect(page.text).toContain('Grade_1_Book.swf');
    const base = link.url.replace(/Grade_1_Book\.swf$/, '');
    // the sound helper for iPad (the platform's own Flash viewer loads it before the player)
    const ka = await http().get('/api/ruffle/kg-audio.js');
    expect(ka.status).toBe(200); expect(ka.headers['content-type']).toMatch(/javascript/); expect(ka.text).toContain("audioSession.type='playback'");
    // Sound check page for tablets: three tests, the real lesson player (same sandbox) and a small Flash tune
    const sc = await http().get('/api/ruffle/sound-check');
    expect(sc.status).toBe(200); expect(sc.text).toContain('Sound check'); expect(sc.text).toContain('/api/ruffle/sound-check-player');
    const sp = await http().get('/api/ruffle/sound-check-player');
    expect(sp.status).toBe(200); expect(sp.headers['content-security-policy']).toMatch(/sandbox allow-scripts/); expect(sp.text).toContain('kg-tone.swf'); expect(sp.text).toContain('Tap to start');
    const tone = await http().get('/api/ruffle/kg-tone.swf').buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (x: Buffer) => d.push(x)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(tone.status).toBe(200); expect((tone.body as Buffer).subarray(0, 3).toString()).toBe('FWS');
    const rjs = await http().get(base + '__ruffle/ruffle.js');
    expect([rjs.status, rjs.headers['content-type']]).toEqual([200, 'text/javascript; charset=utf-8']);
    const sw = await http().get(base + 'Grade_1_Book.swf');
    expect([sw.status, sw.headers['content-type'], sw.headers['access-control-allow-origin']]).toEqual([200, 'application/x-shockwave-flash', '*']);
    expect((await http().get(base + '__ruffle/../package.json')).status).toBe(404);
    const tree = (await admin.get(`/api/reader/editions/${(await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId}`)).body;
    expect(tree.components[0].flipbook).toBe('SWF');
    expect((await admin.delete(`/api/publishing/components/${comp}/flipbook`)).status).toBe(200);
    expect((await teacher.get(`/api/reader/components/${comp}/flipbook`)).status).toBe(404);
  });

  it('a CD can be uploaded unit by unit (one SWF per unit); readers choose the unit', async () => {
    const swf = (n: number) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.alloc(22 + n)]);
    const u1 = await admin.post(`/api/publishing/components/${comp}/flipbook?unit=${encodeURIComponent('Unit 1: Letters')}`).attach('file', swf(1), 'unit1.swf');
    expect(u1.status).toBe(201); expect(u1.body).toMatchObject({ unitTitle: 'Unit 1: Letters', kind: 'SWF', sort: 1 });
    const u2 = await admin.post(`/api/publishing/components/${comp}/flipbook?unit=${encodeURIComponent('Unit 2: Numbers')}`).attach('file', swf(2), 'unit2.swf');
    expect(u2.body).toMatchObject({ unitTitle: 'Unit 2: Numbers', sort: 2 });
    const list = (await admin.get(`/api/publishing/components/${comp}/flipbooks`)).body;
    expect(list.map((x: any) => x.unitTitle)).toEqual(['Unit 1: Letters', 'Unit 2: Numbers']);
    expect((await teacher.get(`/api/publishing/components/${comp}/flipbooks`)).status).toBe(403);
    // readers see the units and open the one they pick
    const first = (await teacher.get(`/api/reader/components/${comp}/flipbook`)).body;
    expect(first.units.map((x: any) => x.title)).toEqual(['Unit 1: Letters', 'Unit 2: Numbers']); expect(first.id).toBe(u1.body.id);
    const second = (await teacher.get(`/api/reader/components/${comp}/flipbook?unit=${u2.body.id}`)).body;
    expect(second.id).toBe(u2.body.id);
    expect((await teacher.get(second.url).set('Sec-Fetch-Dest', 'iframe')).text).toContain('unit2.swf');
    // replace one unit's file (name and place stay), rename and reorder, remove
    const rep = await admin.post(`/api/publishing/components/${comp}/flipbook?replace=${u1.body.id}`).attach('file', swf(3), 'unit1-new.swf');
    expect(rep.body).toMatchObject({ unitTitle: 'Unit 1: Letters', sort: 1, originalName: 'unit1-new.swf' });
    expect((await admin.patch(`/api/publishing/flipbooks/${u2.body.id}`).send({ unitTitle: 'Unit 2: Counting', sort: 0 })).body.unitTitle).toBe('Unit 2: Counting');
    expect((await admin.get(`/api/publishing/components/${comp}/flipbooks`)).body[0].unitTitle).toBe('Unit 2: Counting');
    const tree = (await admin.get(`/api/reader/editions/${(await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId}`)).body;
    expect(tree.components[0]).toMatchObject({ flipbook: 'SWF', flipUnits: 2 });
    expect((await admin.delete(`/api/publishing/flipbooks/${u2.body.id}`)).status).toBe(200);
    expect((await admin.delete(`/api/publishing/flipbooks/${rep.body.id}`)).status).toBe(200);
    expect((await teacher.get(`/api/reader/components/${comp}/flipbook`)).status).toBe(404);
  });

  it('CD lessons can be put together in units: readers see Unit 1, Unit 2…, then the lessons of the one they open', async () => {
    const swf = (n: number) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.alloc(22 + n)]);
    const up = (title: string, group: string, n: number) => admin.post(`/api/publishing/components/${comp}/flipbook?unit=${encodeURIComponent(title)}&group=${encodeURIComponent(group)}`).attach('file', swf(n), `${title}.swf`);
    const a = await up('Lesson 1', 'Unit 1', 1); const b = await up('Lesson 2', 'Unit 1', 2); const c = await up('Lesson 1', 'Unit 2', 3);
    expect(a.status).toBe(201); expect(a.body).toMatchObject({ unitTitle: 'Lesson 1', groupTitle: 'Unit 1' });
    const link = (await teacher.get(`/api/reader/components/${comp}/flipbook`)).body;
    expect(link.units.map((u: any) => [u.group, u.title])).toEqual([['Unit 1', 'Lesson 1'], ['Unit 1', 'Lesson 2'], ['Unit 2', 'Lesson 1']]);
    // rename a unit's lesson's unit, take a lesson out of its unit; replacing a file keeps its unit
    expect((await admin.patch(`/api/publishing/flipbooks/${c.body.id}`).send({ groupTitle: 'Unit 2: Numbers' })).body.groupTitle).toBe('Unit 2: Numbers');
    const rep = await admin.post(`/api/publishing/components/${comp}/flipbook?replace=${b.body.id}`).attach('file', swf(4), 'new.swf');
    expect(rep.body).toMatchObject({ unitTitle: 'Lesson 2', groupTitle: 'Unit 1' });
    expect((await admin.patch(`/api/publishing/flipbooks/${a.body.id}`).send({ groupTitle: '' })).body.groupTitle).toBeNull();
    // a new order in one go (the last lesson typed as number 1): the others move down; a partial or foreign list is refused
    const ord = `/api/publishing/components/${comp}/flipbook-order`;
    expect((await admin.put(ord).send({ ids: [c.body.id, a.body.id, rep.body.id] })).status).toBe(200);
    expect((await admin.get(`/api/publishing/components/${comp}/flipbooks`)).body.map((x: any) => x.id)).toEqual([c.body.id, a.body.id, rep.body.id]);
    expect((await admin.put(ord).send({ ids: [c.body.id, a.body.id] })).status).toBe(400);
    expect((await admin.put(ord).send({ ids: [c.body.id, a.body.id, '00000000-0000-4000-8000-000000000000'] })).status).toBe(400);
    expect((await teacher.put(ord).send({ ids: [a.body.id, c.body.id, rep.body.id] })).status).toBe(403);
    for (const id of [a.body.id, rep.body.id, c.body.id]) expect((await admin.delete(`/api/publishing/flipbooks/${id}`)).status).toBe(200);
  });

  it('a whole CD package: opens on its menu, and the files the menu opens play too (any case, .exe → .swf, 🏠 home)', async () => {
    const swf = (n: number) => Buffer.concat([Buffer.from('FWS'), Buffer.from([10, 30, 0, 0, 0]), Buffer.alloc(22 + n)]);
    const zip = makeZip({ 'big.swf': swf(500), 'Menu.swf': swf(1), 'Unit A/a.swf': swf(2), 'b.swf': swf(3) });
    const up = await admin.post(`/api/publishing/components/${comp}/flipbook`).attach('file', zip, 'Full CD.zip');
    expect(up.body).toMatchObject({ kind: 'SWF', entry: 'Menu.swf', fileCount: 4 });
    const sf = (await admin.get(`/api/publishing/flipbooks/${up.body.id}/start-files`)).body;
    expect(sf).toMatchObject({ entry: 'Menu.swf', total: 4 });
    const link = (await teacher.get(`/api/reader/components/${comp}/flipbook`)).body;
    const base = link.url.replace(/Menu\.swf$/, '');
    // every file of the package is a button under the player: home first, then the others in order
    expect(link.files.map((f: any) => f.label)).toEqual(['Menu', 'A', 'B', 'Big']);
    expect(link.files[0]).toMatchObject({ home: true, url: link.url });
    expect(link.files[1].url).toBe(`${base}Unit%20A/a.swf`);
    const home = await http().get(link.url).set('Sec-Fetch-Dest', 'iframe');
    expect(home.text).toContain('openUrlMode:"allow"'); expect(home.text).toContain('id="kgnav" hidden'); // the 🏠 shows once a lesson opens in this page
    // sound on iPad: the sound helper runs before the player, which waits for a tap when sound is still locked
    expect(home.text.indexOf('window.kgAudio')).toBeLessThan(home.text.indexOf('ruffle.js')); expect(home.text).toContain('Tap to start');
    // the menu opens “unit a/A.SWF” (other case) and fscommand exec “B.exe”: both play, with a way home
    const a = await http().get(base + 'unit%20a/A.SWF').set('Sec-Fetch-Dest', 'iframe');
    expect(a.status).toBe(200); expect(a.text).toContain('Unit%20A/a.swf'); expect(a.text).toContain('id="kgnav">'); expect(a.text).toContain(`${base}Menu.swf`);
    expect(a.headers.vary).toMatch(/Sec-Fetch-Dest/);
    const b = await http().get(base + 'unit%20a/B.exe').set('Sec-Fetch-Dest', 'iframe');
    expect(b.status).toBe(200); expect(b.text).toContain('/b.swf');
    const raw = await http().get(base + 'b.swf'); // the player loading the Flash file itself
    expect(raw.headers['content-type']).toBe('application/x-shockwave-flash');
    // the publisher can choose another file to open on, only one of this CD
    expect((await admin.patch(`/api/publishing/flipbooks/${up.body.id}/start`).send({ file: 'b.swf' })).body.entry).toBe('b.swf');
    expect((await admin.patch(`/api/publishing/flipbooks/${up.body.id}/start`).send({ file: '../x.swf' })).status).toBe(400);
    expect((await teacher.patch(`/api/publishing/flipbooks/${up.body.id}/start`).send({ file: 'b.swf' })).status).toBe(403);
    expect((await admin.delete(`/api/publishing/components/${comp}/flipbook`)).status).toBe(200);
  });

  it('orders the buttons of a CD package: home, letters A–Z, end last', () => {
    const { cdFiles } = require('../src/flipbook/flipbook.service');
    const files = cdFiles(['B.swf', 'End.swf', 'abc_home.swf', 'A.swf', 'Home.swf', 'Z.swf', 'O.swf', 'notes.txt'], 'Home.swf');
    expect(files.map((f: any) => f.label)).toEqual(['Home', 'Abc home', 'A', 'B', 'O', 'Z', 'End']);
    expect(files.find((f: any) => f.label === 'End')).toMatchObject({ end: true, home: false });
    expect(cdFiles(['unit10.swf', 'unit2.swf', 'menu.swf'], 'menu.swf').map((f: any) => f.path)).toEqual(['menu.swf', 'unit2.swf', 'unit10.swf']);
  });
});
