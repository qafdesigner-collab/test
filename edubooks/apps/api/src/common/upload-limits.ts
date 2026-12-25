import { PayloadTooLargeException } from '@nestjs/common';

/**
 * Size limits for files that school users (teachers, students, parents, school admins) upload: photos, videos,
 * PDFs, voice recordings and other files. Publisher staff uploading books and media have their own, larger limits.
 * A host can change them with UPLOAD_MAX_IMAGE_MB, UPLOAD_MAX_VIDEO_MB, UPLOAD_MAX_PDF_MB, UPLOAD_MAX_AUDIO_MB,
 * UPLOAD_MAX_OTHER_MB.
 */
const mb = (name: string, def: number) => { const v = Number(process.env[name]); return (Number.isFinite(v) && v > 0 ? v : def) * 1048576; };
export const UPLOAD_LIMITS = {
  image: mb('UPLOAD_MAX_IMAGE_MB', 2),
  video: mb('UPLOAD_MAX_VIDEO_MB', 10),
  pdf: mb('UPLOAD_MAX_PDF_MB', 10),
  audio: mb('UPLOAD_MAX_AUDIO_MB', 10),
  other: mb('UPLOAD_MAX_OTHER_MB', 2),
};
export type UploadKind = keyof typeof UPLOAD_LIMITS;
const NAMES: Record<UploadKind, string> = { image: 'Photos', video: 'Videos', pdf: 'PDF files', audio: 'Recordings', other: 'Files' };

export function uploadKind(mime?: string | null, name?: string | null): UploadKind {
  const m = (mime ?? '').toLowerCase(); const ext = (name ?? '').toLowerCase().split('.').pop() ?? '';
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(ext)) return 'image';
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('audio/') || ['mp3', 'm4a', 'ogg', 'wav', 'opus'].includes(ext)) return 'audio';
  return 'other';
}
const fmt = (b: number) => `${Math.round((b / 1048576) * 10) / 10} MB`;

/** Throws a clear message when a file is over the limit for its kind (e.g. “Photos can be up to 2 MB — this one is 3.4 MB”). */
export function checkUploadSize(bytes: number, mime?: string | null, name?: string | null) {
  const kind = uploadKind(mime, name); const max = UPLOAD_LIMITS[kind];
  if (bytes > max) throw new PayloadTooLargeException(`${NAMES[kind]} can be up to ${fmt(max)} — this one is ${fmt(bytes)}.`);
  return kind;
}
