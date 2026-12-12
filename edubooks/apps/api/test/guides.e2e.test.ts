import { createApp, login, ownerPool } from './helpers';

describe('Getting started: first-login tour and training parts, per person', () => {
  let app: any; let teacher: any; let parent: any; let principal: any; const owner = ownerPool();
  beforeAll(async () => {
    app = await createApp();
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); parent = await login(app, 'parent1', 'Parent@123', 'SUN01'); principal = await login(app, 'principal', 'School@12345', 'SUN01');
    await owner.query(`DELETE FROM user_guides WHERE user_id IN (SELECT id FROM users WHERE username IN ('teacher1','parent1'))`);
  });
  afterAll(async () => { await owner.query(`DELETE FROM user_guides WHERE user_id IN (SELECT id FROM users WHERE username IN ('teacher1','parent1'))`); await owner.end(); await app.close(); });

  it('starts empty, remembers the tour and each part once, and can start again', async () => {
    expect((await teacher.get('/api/me/guide')).body).toEqual({ tourDone: false, done: [] });
    expect((await teacher.post('/api/me/guide').send({ tour: true })).body).toEqual({ tourDone: true, done: [] });
    await teacher.post('/api/me/guide').send({ part: 'books' });
    expect((await teacher.post('/api/me/guide').send({ part: 'books' })).body.done).toEqual(['books']);
    expect((await teacher.post('/api/me/guide').send({ part: 'ai' })).body).toEqual({ tourDone: true, done: ['books', 'ai'] });
    expect((await teacher.post('/api/me/guide').send({ part: 'Bad Part!' })).status).toBe(400);
    expect((await parent.get('/api/me/guide')).body.tourDone).toBe(false); // everyone has their own
    expect((await parent.post('/api/me/guide').send({ part: 'child' })).status).toBe(200);
  });

  it('the school admin sees how far teachers have got', async () => {
    const list = (await principal.get('/api/school/guides')).body;
    expect(list.find((u: any) => u.name && u.role === 'TEACHER' && u.parts === 2)).toBeTruthy();
    expect((await teacher.get('/api/school/guides')).status).toBe(403);
    expect((await teacher.post('/api/me/guide/reset')).body).toEqual({ tourDone: false, done: [] });
  });
});
