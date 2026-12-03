import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Req, Res, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { IsHexColor, IsOptional, IsString, MaxLength } from 'class-validator';
import { Allow } from 'class-validator';
import { diskStorage } from 'multer';
import { Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import { sql } from 'drizzle-orm';
import { ManualTx, Public, Roles } from '../common/decorators';
import { appTmp } from '../common/tmp';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AssetsService } from '../storage/assets.service';
import { imagesOf, sanitizeLoginDesign } from './login-design';
import { StorageModule } from '../storage/storage.module';

class BrandingDto {
  @IsOptional() @IsString() @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(140) tagline?: string;
  @IsOptional() @IsHexColor() primaryColor?: string;
}
/** The design is checked field by field in sanitizeLoginDesign (null = back to the standard page). */
class LoginDesignDto { @Allow() design?: unknown }
const DEFAULTS = { name: 'Knowledge Gate', tagline: 'Books, licences and learning — in one place.', primaryColor: '#4f46e5' };
export const LOGO_TYPES: Record<string, { mime: string; magic: (b: Buffer) => boolean }> = {
  png: { mime: 'image/png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  webp: { mime: 'image/webp', magic: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
};

@Injectable()
export class BrandingService {
  constructor(private readonly db: DbService, private readonly assets: AssetsService, private readonly audit: AuditService) {}

  /** Public: the install's publisher (BRANDING_PUBLISHER_SLUG, or the first publisher). */
  async publicBranding(inTx = false) {
    // inTx: right after a change, read it inside the same (not yet committed) transaction
    const { rows } = await (inTx ? this.db.q : this.db.root).execute(sql`SELECT * FROM public_branding(${process.env.BRANDING_PUBLISHER_SLUG ?? ''})`);
    const r = rows[0] as any;
    const b = r?.branding ?? {};
    return {
      name: b.name || DEFAULTS.name, tagline: b.tagline || DEFAULTS.tagline,
      primaryColor: b.primaryColor || DEFAULTS.primaryColor, logoUrl: b.logo ? `/api/branding/logo?v=${b.logo.v}` : null, publisher: r?.name ?? null,
      appIcon: b.appIcons ? `/api/branding/app-icon/192?v=${b.appIcons.v}` : null,
      // the designed sign-in page (null = the standard one); pictures are served from /api/branding/login-image/:id
      loginDesign: b.loginDesign ?? null,
    };
  }

  /** Web-app manifest: the installed app carries the publisher's name, colour and logo icon. */
  async manifest() {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM public_branding(${process.env.BRANDING_PUBLISHER_SLUG ?? ''})`);
    const b = (rows[0] as any)?.branding ?? {}; const name = b.name || DEFAULTS.name; const ic = b.appIcons;
    const icon = (size: string, file: string, purpose?: string) => ({ src: ic ? `/api/branding/app-icon/${size}?v=${ic.v}` : file, sizes: size === 'maskable' ? '512x512' : `${size}x${size}`, type: 'image/png', ...(purpose ? { purpose } : {}) });
    return {
      id: '/portal', name, short_name: name.length > 14 ? name.split(/\s+/)[0].slice(0, 14) : name, description: b.tagline || DEFAULTS.tagline,
      start_url: '/portal', scope: '/', display: 'standalone', orientation: 'any', background_color: '#ffffff', theme_color: b.primaryColor || DEFAULTS.primaryColor,
      icons: [icon('192', '/icon-192.png'), icon('512', '/icon-512.png'), icon('maskable', '/icon-maskable-512.png', 'maskable')],
    };
  }

  /** The home-screen icon in one size, or null when the default icon applies. */
  async appIcon(size: string) {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM public_branding(${process.env.BRANDING_PUBLISHER_SLUG ?? ''})`);
    const k = (rows[0] as any)?.branding?.appIcons?.[size];
    return k ? this.assets.driver.read(k) : null;
  }

  /** Icons made in the browser from the logo (square PNGs), so no image tools are needed on the server. */
  async setAppIcons(files: Record<string, Express.Multer.File[] | undefined>) {
    const out: Record<string, string> = {}; const v = randomBytes(4).toString('hex');
    for (const [field, size] of [['icon192', 192], ['icon512', 512], ['maskable', 512], ['apple', 180]] as const) {
      const f = files[field]?.[0];
      if (!f) throw new BadRequestException(`Missing the ${field} icon`);
      if (!LOGO_TYPES.png.magic(f.buffer) || f.buffer.readUInt32BE(16) !== size || f.buffer.readUInt32BE(20) !== size) throw new BadRequestException(`The ${field} icon must be a ${size}×${size} PNG`);
      const key = `${this.db.ctx.publisherId}/branding/app-${field}-${v}.png`;
      const tmp = `${appTmp('uploads')}/${randomBytes(8).toString('hex')}.png`;
      fs.writeFileSync(tmp, f.buffer);
      try { await this.assets.driver.putFile(key, tmp, 'image/png'); } finally { fs.rmSync(tmp, { force: true }); }
      out[field === 'icon192' ? '192' : field === 'icon512' ? '512' : field === 'apple' ? '180' : 'maskable'] = key;
    }
    const before = await this.current();
    await this.save({ ...before, appIcons: { ...out, v } }, 'Made the home-screen app icon from the logo', before);
    return this.publicBranding(true);
  }
  async removeAppIcons() {
    const before = await this.current(); const { appIcons, ...rest } = before;
    await this.save(rest, 'Back to the default app icon', before);
    return this.publicBranding(true);
  }
  /** Saves the sign-in page design (checked and cleaned); null goes back to the standard page. */
  async setLoginDesign(design: unknown) {
    const before = await this.current();
    if (design === null) { const { loginDesign, ...rest } = before; await this.save(rest, 'Sign-in page back to the standard design', before); return this.publicBranding(true); }
    const d = sanitizeLoginDesign(design);
    const used = imagesOf(d); const images = Object.fromEntries(Object.entries(before.loginImages ?? {}).filter(([k]) => used.has(k)));
    for (const id of used) if (!images[id]) throw new BadRequestException('A picture in the design is missing — upload it again.');
    await this.save({ ...before, loginDesign: d, loginImages: images }, 'Designed the sign-in page', before);
    return this.publicBranding(true);
  }
  /** A picture for the sign-in page (PNG, JPG or WebP); returns its id for the design. */
  async addLoginImage(file: Express.Multer.File) {
    try {
      const buf = fs.readFileSync(file.path);
      const ext = Object.keys(LOGO_TYPES).find((k) => LOGO_TYPES[k].magic(buf));
      if (!ext) throw new BadRequestException('The picture must be a PNG, JPG or WebP image.');
      const id = createHash('sha256').update(buf).digest('hex').slice(0, 16);
      const key = `${this.db.ctx.publisherId}/branding/login-${id}.${ext}`;
      await this.assets.driver.putFile(key, file.path, LOGO_TYPES[ext].mime);
      const before = await this.current(); const images = { ...(before.loginImages ?? {}) };
      if (Object.keys(images).length >= 40) throw new BadRequestException('Too many pictures — save the design first (unused pictures are then removed).');
      images[id] = { key, mime: LOGO_TYPES[ext].mime };
      await this.save({ ...before, loginImages: images }, 'Uploaded a picture for the sign-in page', before);
      return { id, url: `/api/branding/login-image/${id}` };
    } finally { fs.rmSync(file.path, { force: true }); }
  }
  async loginImage(id: string) {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM public_branding(${process.env.BRANDING_PUBLISHER_SLUG ?? ''})`);
    const i = (rows[0] as any)?.branding?.loginImages?.[id];
    if (!i) throw new NotFoundException();
    return { stream: await this.assets.driver.read(i.key), mime: i.mime };
  }
  async logo() {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM public_branding(${process.env.BRANDING_PUBLISHER_SLUG ?? ''})`);
    const l = (rows[0] as any)?.branding?.logo;
    if (!l) throw new NotFoundException();
    return { stream: await this.assets.driver.read(l.key), mime: l.mime };
  }

  private async current() {
    const { rows } = await this.db.q.execute(sql`SELECT coalesce(settings -> 'branding', '{}'::jsonb) AS b FROM publishers WHERE id = ${this.db.ctx.publisherId}`);
    return (rows[0] as any)?.b ?? {};
  }
  private async save(b: any, summary: string, before: any) {
    await this.db.q.execute(sql`SELECT set_branding(${JSON.stringify(b)}::jsonb)`);
    await this.audit.log('branding.update', 'publisher', this.db.ctx.publisherId, summary, before, b);
  }
  async update(d: BrandingDto) {
    const before = await this.current();
    const b = { ...before, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) };
    await this.save(b, 'Updated branding (name, tagline or colour)', before);
    return this.publicBranding(true);
  }
  async setLogo(file: Express.Multer.File) {
    try {
      const buf = fs.readFileSync(file.path);
      const ext = Object.keys(LOGO_TYPES).find((k) => LOGO_TYPES[k].magic(buf));
      if (!ext) throw new BadRequestException('The logo must be a PNG, JPG or WebP image.');
      const sha = createHash('sha256').update(buf).digest('hex');
      const key = `${this.db.ctx.publisherId}/branding/logo-${sha.slice(0, 16)}.${ext}`;
      await this.assets.driver.putFile(key, file.path, LOGO_TYPES[ext].mime);
      const before = await this.current();
      await this.save({ ...before, logo: { key, mime: LOGO_TYPES[ext].mime, v: sha.slice(0, 8) } }, 'Uploaded a new logo', before);
      return this.publicBranding(true);
    } finally { fs.rmSync(file.path, { force: true }); }
  }
  async removeLogo() {
    const before = await this.current();
    const { logo, ...rest } = before;
    await this.save(rest, 'Removed the logo', before);
    return this.publicBranding(true);
  }
}

@ApiTags('branding')
@Controller('branding')
export class BrandingController {
  constructor(private readonly svc: BrandingService, private readonly db: DbService) {}
  @Public() @SkipThrottle() @ManualTx() @Get() get() { return this.svc.publicBranding(); }
  @Public() @SkipThrottle() @ManualTx() @Get('logo')
  async logo(@Res() res: Response) {
    const l = await this.svc.logo();
    res.setHeader('Content-Type', l.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // public logo; also shown inside sandboxed book frames
    l.stream.on('error', () => res.destroy()).pipe(res);
  }
  @Roles('PUBLISHER_ADMIN') @Patch() update(@Body() d: BrandingDto) { return this.svc.update(d); }
  @Roles('PUBLISHER_ADMIN') @ManualTx() @Post('logo')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: appTmp('uploads'), filename: (_r: any, _f: any, cb: any) => cb(null, randomBytes(16).toString('hex')) }), limits: { fileSize: 2 * 1048576, files: 1 } }))
  upload(@UploadedFile() file: Express.Multer.File, @Req() req: any) {
    if (!file) throw new BadRequestException('Choose an image');
    return this.db.withContext(req.ctx, () => this.svc.setLogo(file));
  }
  @Roles('PUBLISHER_ADMIN') @Delete('logo') remove() { return this.svc.removeLogo(); }

  // ---- the designed sign-in page
  @Roles('PUBLISHER_ADMIN') @Put('login-design') loginDesign(@Body() d: LoginDesignDto) { return this.svc.setLoginDesign(d.design ?? null); }
  @Roles('PUBLISHER_ADMIN') @ManualTx() @Post('login-image')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: appTmp('uploads'), filename: (_r: any, _f: any, cb: any) => cb(null, randomBytes(16).toString('hex')) }), limits: { fileSize: 4 * 1048576, files: 1 } }))
  loginImageUpload(@UploadedFile() file: Express.Multer.File, @Req() req: any) {
    if (!file) throw new BadRequestException('Choose a picture');
    return this.db.withContext(req.ctx, () => this.svc.addLoginImage(file));
  }
  @Public() @SkipThrottle() @ManualTx() @Get('login-image/:id')
  async loginImage(@Param('id') id: string, @Res() res: Response) {
    if (!/^[a-z0-9]{8,32}$/.test(id)) throw new NotFoundException();
    const l = await this.svc.loginImage(id);
    res.setHeader('Content-Type', l.mime); res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    l.stream.on('error', () => res.destroy()).pipe(res);
  }

  @Public() @SkipThrottle() @ManualTx() @Get('manifest')
  async manifest(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/manifest+json'); res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(JSON.stringify(await this.svc.manifest()));
  }
  @Public() @SkipThrottle() @ManualTx() @Get('app-icon/:size')
  async appIcon(@Param('size') size: string, @Res() res: Response) {
    const defaults: Record<string, string> = { '192': '/icon-192.png', '512': '/icon-512.png', maskable: '/icon-maskable-512.png', '180': '/apple-touch-icon.png' };
    if (!defaults[size]) throw new NotFoundException();
    const s = await this.svc.appIcon(size);
    if (!s) { res.redirect(302, defaults[size]); return; }
    res.setHeader('Content-Type', 'image/png'); res.setHeader('Cache-Control', 'public, max-age=86400');
    s.on('error', () => res.destroy()).pipe(res);
  }
  @Roles('PUBLISHER_ADMIN') @ManualTx() @Post('app-icons')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'icon192', maxCount: 1 }, { name: 'icon512', maxCount: 1 }, { name: 'maskable', maxCount: 1 }, { name: 'apple', maxCount: 1 }], { limits: { fileSize: 1048576, files: 4 } }))
  appIcons(@UploadedFiles() files: Record<string, Express.Multer.File[]>, @Req() req: any) {
    return this.db.withContext(req.ctx, () => this.svc.setAppIcons(files ?? {}));
  }
  @Roles('PUBLISHER_ADMIN') @Delete('app-icons') removeAppIcons() { return this.svc.removeAppIcons(); }
}

@Module({ imports: [StorageModule], controllers: [BrandingController], providers: [BrandingService] })
export class BrandingModule {}
