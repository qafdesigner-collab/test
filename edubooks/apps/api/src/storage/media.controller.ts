import { BadRequestException, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import * as fs from 'fs';
import { netError } from '../common/net-error';
import * as path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { createGunzip } from 'zlib';
import { Roles } from '../common/decorators';
import { ffmpeg, mediaStatus, toolsDir } from './media-optimize';

/** A ready-made ffmpeg for 64-bit Linux servers (downloaded by the server itself when the super admin asks for it). */
const FFMPEG_URL = process.env.FFMPEG_DOWNLOAD_URL || 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-linux-x64.gz';

@ApiTags('system')
@Controller('system/media')
export class MediaController {
  @Roles('PUBLISHER_ADMIN') @Get() status() { return { ...mediaStatus(), canInstallVideo: process.platform === 'linux' && process.arch === 'x64' }; }

  /** Video compression with one click: the server downloads ffmpeg into the app's own tools folder (no root needed). */
  @Roles('PUBLISHER_ADMIN') @Post('ffmpeg') @HttpCode(200)
  async installFfmpeg() {
    if (process.platform !== 'linux' || process.arch !== 'x64') throw new BadRequestException('Automatic download works on 64-bit Linux servers only.');
    if (ffmpeg(true)) return mediaStatus();
    const target = path.join(toolsDir(), 'ffmpeg'); const tmp = `${target}.download`;
    try {
      const res = await fetch(FFMPEG_URL, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`the download answered with HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body as any), createGunzip(), fs.createWriteStream(tmp, { mode: 0o755 }));
      fs.renameSync(tmp, target); fs.chmodSync(target, 0o755);
    } catch (e: any) {
      fs.rmSync(tmp, { force: true });
      throw new BadRequestException(`Could not add video compression: ${netError(e, FFMPEG_URL)}`);
    }
    if (!ffmpeg(true)) { fs.rmSync(target, { force: true }); throw new BadRequestException('The video tool was downloaded but does not run on this server.'); }
    return mediaStatus();
  }
}
