/* The UAE school service agreement: the school admin accepts it, the record is kept as evidence, a new version asks again. */
import { INestApplication } from '@nestjs/common';
import { appPool, createApp, login } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app?.close(); });

describe('School service agreement (UAE)', () => {
  it('is accepted once by the school admin, recorded unchanged, and asked again after a new version', async () => {
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const admin = await login(app, 'admin', 'Admin@12345');
    let a = (await principal.get('/api/agreement').expect(200)).body;
    expect(a).toMatchObject({ required: true, signed: false, demo: false });
    expect(a.sections.map((s: any) => s.title)).toEqual(expect.arrayContaining(['6. Personal data protection', '7. Child protection and safety', '19. Governing law and disputes']));
    const all = JSON.stringify(a.sections);
    expect(all).toMatch(/Federal Decree-Law No\. 45 of 2021/); expect(all).toMatch(/Wadeema/); expect(all).toMatch(/Emirate of Dubai/);
    expect(a.confirmations).toHaveLength(4);

    // all four boxes, the current version, a name and a title are needed
    await principal.post('/api/agreement/accept').send({ signerName: 'Sara Ahmed', signerTitle: 'Principal', version: a.version, confirm: [true, true, true, false] }).expect(400);
    await principal.post('/api/agreement/accept').send({ signerName: 'Sara Ahmed', signerTitle: 'Principal', version: 'UAE-0.9', confirm: [true, true, true, true] }).expect(400);
    await principal.post('/api/agreement/accept').send({ signerName: 'S', signerTitle: 'Principal', version: a.version, confirm: [true, true, true, true] }).expect(400);
    const ok = (await principal.post('/api/agreement/accept').send({ signerName: 'Sara Ahmed', signerTitle: 'Principal', version: a.version, confirm: [true, true, true, true] }).expect(201)).body;
    a = (await principal.get('/api/agreement').expect(200)).body;
    expect(a.signed).toBe(true); expect(a.history[0]).toMatchObject({ signerName: 'Sara Ahmed', current: true });

    // the signed copy: exact text, fingerprint and evidence
    const rec = (await principal.get(`/api/agreement/records/${ok.id}`).expect(200)).body;
    expect(rec).toMatchObject({ signerName: 'Sara Ahmed', signerTitle: 'Principal', version: a.version });
    expect(rec.body).toMatch(/^School Service Agreement/); expect(rec.textHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rec.confirmations).toHaveLength(4);
    // teachers cannot use it; records cannot be changed by the app
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    await teacher.get('/api/agreement').expect(403);
    const pool = appPool();
    await expect(pool.query(`UPDATE school_agreements SET signer_name = 'X'`)).rejects.toThrow(/permission denied/);
    await expect(pool.query(`DELETE FROM school_agreements`)).rejects.toThrow(/permission denied/);
    await pool.end();

    // the super admin sees who signed; a new emirate makes a new version that must be accepted again
    let list = (await admin.get('/api/agreement/schools').expect(200)).body;
    expect(list.schools.find((s: any) => s.code === 'SUN01')).toMatchObject({ state: 'SIGNED', last: { signerName: 'Sara Ahmed' } });
    const st = (await admin.put('/api/agreement/settings').send({ emirate: 'Abu Dhabi', courts: 'ADGM' }).expect(200)).body;
    expect(st.version).not.toBe(a.version);
    expect(JSON.stringify(st.sections)).toMatch(/ADGM Courts/);
    a = (await principal.get('/api/agreement').expect(200)).body;
    expect(a).toMatchObject({ signed: false, required: true }); expect(a.history[0].current).toBe(false);
    list = (await admin.get('/api/agreement/schools').expect(200)).body;
    expect(list.schools.find((s: any) => s.code === 'SUN01').state).toBe('OLD');
    // switching the requirement off does not make a new version
    const off = (await admin.put('/api/agreement/settings').send({ required: false }).expect(200)).body;
    expect(off.version).toBe(st.version);
    expect((await principal.get('/api/agreement').expect(200)).body.required).toBe(false);
    // school admins cannot change the settings
    await principal.put('/api/agreement/settings').send({ required: false }).expect(403);
  });

  it('the super admin can edit the whole text; schools see it with their own details', async () => {
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const admin = await login(app, 'admin', 'Admin@12345');
    let st = (await admin.get('/api/agreement/settings').expect(200)).body;
    expect(st.edited).toBe(false);
    expect(st.editable[0].paragraphs[0]).toMatch(/\{\{school\}\}/);
    const custom = [
      { title: '1. Parties', paragraphs: ['This agreement is between us and {{school}}, of {{schoolAddress}}.', 'Notices go to {{schoolEmail}}.'] },
      { title: '2. Law', paragraphs: ['The laws of the Emirate of {{emirate}} apply.'] },
    ];
    const before = st.version;
    st = (await admin.put('/api/agreement/settings').send({ custom, required: true }).expect(200)).body;
    expect(st.edited).toBe(true); expect(st.version).not.toBe(before);
    const a = (await principal.get('/api/agreement').expect(200)).body;
    expect(a.sections.map((x: any) => x.title)).toEqual(['1. Parties', '2. Law']);
    expect(a.sections[0].paragraphs[0]).toMatch(/^This agreement is between us and Sunrise Grammar School/);
    expect(a.sections[0].paragraphs[0]).not.toMatch(/\{\{/);
    expect(a.sections[1].paragraphs[0]).toMatch(/Emirate of Abu Dhabi/); // set in the first test
    expect(a.signed).toBe(false);
    const ok = (await principal.post('/api/agreement/accept').send({ signerName: 'Sara Ahmed', signerTitle: 'Principal', version: a.version, confirm: [true, true, true, true] }).expect(201)).body;
    expect((await principal.get(`/api/agreement/records/${ok.id}`).expect(200)).body.body).toMatch(/This agreement is between us and Sunrise Grammar School/);
    // an empty text is refused; reset goes back to the standard text as a new version
    await admin.put('/api/agreement/settings').send({ custom: [{ title: '1. Empty', paragraphs: ['  '] }] }).expect(400);
    st = (await admin.put('/api/agreement/settings').send({ reset: true }).expect(200)).body;
    expect(st.edited).toBe(false); expect(st.sections.length).toBeGreaterThanOrEqual(20);
    expect((await principal.get('/api/agreement').expect(200)).body.signed).toBe(false);
  });
});
