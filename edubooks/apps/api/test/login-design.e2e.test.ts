import { createApp, login } from './helpers';
import request from 'supertest';

describe('Login page designer: the super admin designs the sign-in page; everyone sees it', () => {
  let app: any; let admin: any; let editor: any;
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); editor = await login(app, 'editor', 'Admin@12345'); });
  afterAll(async () => { await admin.put('/api/branding/login-design').send({ design: null }); await app.close(); });

  it('saves a design, cleaned: unknown blocks and unsafe links go, there is exactly one form, colours are checked', async () => {
    const design = {
      layout: 'split-right', page: { type: 'white' }, side: { type: 'gradient', color: '#112233', color2: 'red;}', angle: 90 },
      card: { style: 'glass', radius: 99, width: 'md', button: '#ff0000' }, sideAlign: 'center',
      blocks: [
        { id: 'h', type: 'heading', zone: 'side', props: { text: 'Welcome to {name}', size: 'xl', color: '#ffffff' } },
        { id: 'b', type: 'button', zone: 'side', props: { label: 'Bad', url: 'javascript:alert(1)' } },
        { id: 'ok', type: 'button', zone: 'main', props: { label: 'Website', url: 'https://example.com' } },
        { id: 'x', type: 'script', zone: 'main', props: { text: '<script>' } },
        { id: 'f1', type: 'form', zone: 'side' }, { id: 'f2', type: 'form', zone: 'main' },
      ],
    };
    const r = await admin.put('/api/branding/login-design').send({ design });
    expect(r.status).toBe(200);
    const d = r.body.loginDesign;
    expect(d).toMatchObject({ layout: 'split-right', sideAlign: 'center', card: { style: 'glass', radius: 32, width: 'md', button: '#ff0000' } });
    expect(d.side.color).toBe('#112233'); expect(d.side.color2).toBeUndefined();
    expect(d.blocks.filter((b: any) => b.type === 'form')).toEqual([expect.objectContaining({ zone: 'main' })]);
    expect(d.blocks.find((b: any) => b.id === 'b').props.url).toBeUndefined(); // javascript: link removed
    expect(d.blocks.find((b: any) => b.id === 'ok').props.url).toBe('https://example.com');
    expect(d.blocks.find((b: any) => b.id === 'x').type).toBe('text'); // unknown block became plain text
    // everyone (signed out too) gets it with the branding
    const pub = await request(app.getHttpServer()).get('/api/branding');
    expect(pub.body.loginDesign.blocks.find((b: any) => b.id === 'h').props.text).toBe('Welcome to {name}');
  });

  it('pictures must be the publisher\'s own uploads; they are served publicly for the sign-in page', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
    const up = await admin.post('/api/branding/login-image').attach('file', png, 'pic.png');
    expect(up.status).toBe(201); expect(up.body.id).toMatch(/^[a-z0-9]{16}$/);
    const get = await request(app.getHttpServer()).get(`/api/branding/login-image/${up.body.id}`);
    expect(get.status).toBe(200); expect(get.headers['content-type']).toBe('image/png');
    const ok = await admin.put('/api/branding/login-design').send({ design: { layout: 'full', page: { type: 'image', image: up.body.id }, blocks: [] } });
    expect(ok.status).toBe(200); expect(ok.body.loginDesign.page.image).toBe(up.body.id);
    const bad = await admin.put('/api/branding/login-design').send({ design: { layout: 'full', page: { type: 'image', image: 'abcdef0123456789' }, blocks: [] } });
    expect(bad.status).toBe(400);
    expect((await admin.post('/api/branding/login-image').attach('file', Buffer.from('not an image'), 'x.png')).status).toBe(400);
  });

  it('only the super admin can change it, and it can go back to the standard page', async () => {
    expect((await editor.put('/api/branding/login-design').send({ design: { layout: 'center', blocks: [] } })).status).toBe(403);
    const r = await admin.put('/api/branding/login-design').send({ design: null });
    expect(r.status).toBe(200); expect(r.body.loginDesign).toBeNull();
  });
});
