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

  it('videos: sent in pieces (MP4 / WebM only), streamed in parts, used as a background or a video part', async () => {
    const fs = require('fs'); const os = require('os'); const path = require('path'); const { execFileSync } = require('child_process');
    const f = path.join(os.tmpdir(), `kg-clip-${Date.now()}.mp4`);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f]);
    const buf = fs.readFileSync(f); fs.rmSync(f, { force: true });
    const send = async (data: Buffer) => {
      const st = (await admin.post('/api/uploads').send({ name: 'clip.mp4', size: data.length, key: `clip|${data.length}|${Math.random()}` })).body;
      for (let i = 0; i < st.pieces; i++) await admin.put(`/api/uploads/${st.id}/${i}`).set('Content-Type', 'application/octet-stream').send(data.subarray(i * st.chunkSize, (i + 1) * st.chunkSize));
      return admin.post('/api/branding/login-video-from-upload').send({ uploadId: st.id });
    };
    expect((await send(Buffer.from('this is not a video at all, just text'))).status).toBe(400);
    const up = await send(buf); expect(up.status).toBe(201); expect(up.body.id).toMatch(/^[a-z0-9]{16}$/);
    const part = await request(app.getHttpServer()).get(`/api/branding/login-video/${up.body.id}`).set('Range', 'bytes=0-99');
    expect(part.status).toBe(206); expect(part.headers['content-range']).toMatch(/^bytes 0-99\//); expect(part.body.length).toBe(100);
    const d = await admin.put('/api/branding/login-design').send({ design: { layout: 'split-left', side: { type: 'video', video: up.body.id, dim: 40 },
      blocks: [{ id: 'v', type: 'video', zone: 'side', props: { video: up.body.id } }, { id: 'yt', type: 'video', zone: 'side', props: { url: 'https://www.youtube.com/watch?v=abcdefghijk' } }, { id: 'bad', type: 'video', zone: 'side', props: { url: 'https://evil.example/x' } }] } });
    expect(d.status).toBe(200);
    expect(d.body.loginDesign.side).toMatchObject({ type: 'video', video: up.body.id, dim: 40 });
    const vb = (id: string) => d.body.loginDesign.blocks.find((b: any) => b.id === id).props;
    expect(vb('v').video).toBe(up.body.id); expect(vb('yt').url).toMatch(/youtube/); expect(vb('bad').url).toBeUndefined(); // only YouTube / Vimeo links
    expect((await admin.put('/api/branding/login-design').send({ design: { side: { type: 'video', video: 'abcdef0123456789' }, blocks: [] } })).status).toBe(400);
  });

  it('phones have their own design: one panel, one column (all parts in it), its own background; videos can play once', async () => {
    const r = await admin.put('/api/branding/login-design').send({ design: {
      layout: 'split-left', side: { type: 'brand' }, blocks: [{ id: 'h', type: 'heading', zone: 'side', props: { text: 'Computer' } }],
      mobile: { page: { type: 'color', color: '#123456', loop: false }, card: { style: 'glass' },
        blocks: [{ id: 'p', type: 'heading', zone: 'side', props: { text: 'Phone only' } }, { id: 'f', type: 'form' }, { id: 'f2', type: 'form', zone: 'side' }] } } });
    expect(r.status).toBe(200);
    const m = r.body.loginDesign.mobile;
    expect(m.page).toMatchObject({ type: 'color', color: '#123456', loop: false });
    expect(m.card.style).toBe('glass');
    expect(m.blocks.every((b: any) => b.zone === 'main')).toBe(true); // one column only
    expect(m.blocks.filter((b: any) => b.type === 'form')).toHaveLength(1);
    expect(m.blocks.find((b: any) => b.id === 'p').props.text).toBe('Phone only');
    expect(r.body.loginDesign.blocks.some((b: any) => b.props?.text === 'Phone only')).toBe(false); // the computer design is separate
    expect(r.body.loginDesign.side.loop).toBe(true); // backgrounds loop unless switched off
  });

  it('only the super admin can change it, and it can go back to the standard page', async () => {
    expect((await editor.put('/api/branding/login-design').send({ design: { layout: 'center', blocks: [] } })).status).toBe(403);
    const r = await admin.put('/api/branding/login-design').send({ design: null });
    expect(r.status).toBe(200); expect(r.body.loginDesign).toBeNull();
  });
});
