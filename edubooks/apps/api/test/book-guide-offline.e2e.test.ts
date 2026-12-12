/* Book guide without an AI service: the facts still work; asking says plainly that no AI is connected. */
import { createApp, login } from './helpers';

describe('Book guide with no AI connected', () => {
  let app: any; let admin: any;
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); });
  afterAll(async () => { await app.close(); });
  it('shows the facts and explains that the AI is not connected', async () => {
    const b = (await admin.get('/api/guide/books')).body.find((x: any) => x.title === 'KG English');
    const r = await admin.get(`/api/guide/books/${b.id}`);
    expect(r.status).toBe(200); expect(r.body.aiLive).toBe(false); expect(r.body.facts.parts.length).toBeGreaterThan(0);
    const a = await admin.post(`/api/guide/books/${b.id}/ask`).send({ question: 'Who wrote it?' });
    expect(a.status).toBe(503); expect(a.body.message).toMatch(/No AI service is connected/);
  });
});
