import { UPLOAD_LIMITS, checkUploadSize, uploadKind } from '../src/common/upload-limits';

describe('Upload limits for school users', () => {
  const MB = 1048576;
  it('photos 2 MB, videos 10 MB, PDFs 10 MB, recordings 10 MB, other files 2 MB', () => {
    expect(UPLOAD_LIMITS).toEqual({ image: 2 * MB, video: 10 * MB, pdf: 10 * MB, audio: 10 * MB, other: 2 * MB });
    expect(uploadKind('image/jpeg')).toBe('image'); expect(uploadKind(null, 'Lesson.PDF')).toBe('pdf');
    expect(uploadKind('video/mp4')).toBe('video'); expect(uploadKind('audio/webm')).toBe('audio'); expect(uploadKind('application/zip', 'a.zip')).toBe('other');
  });
  it('accepts files up to the limit and explains when one is too big', () => {
    expect(checkUploadSize(2 * MB, 'image/png')).toBe('image');
    expect(() => checkUploadSize(2 * MB + 1, 'image/png')).toThrow('Photos can be up to 2 MB');
    expect(() => checkUploadSize(Math.round(3.4 * MB), 'image/jpeg')).toThrow('this one is 3.4 MB');
    expect(checkUploadSize(9 * MB, 'video/mp4')).toBe('video');
    expect(() => checkUploadSize(11 * MB, 'video/mp4')).toThrow('Videos can be up to 10 MB');
    expect(() => checkUploadSize(11 * MB, 'application/pdf')).toThrow('PDF files can be up to 10 MB');
    expect(() => checkUploadSize(3 * MB, 'application/zip', 'x.zip')).toThrow('Files can be up to 2 MB');
  });
});
