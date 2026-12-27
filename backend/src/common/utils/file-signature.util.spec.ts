import { detectFileType } from './file-signature.util';

describe('detectFileType', () => {
  it.each([
    ['PDF', Buffer.from('%PDF-1.7 ...'), 'application/pdf'],
    ['JPEG', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg'],
    [
      'PNG',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      'image/png',
    ],
    [
      'WebP',
      Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'binary'),
      'image/webp',
    ],
  ])('recognises %s by its magic bytes', (_name, buffer, mime) => {
    expect(detectFileType(buffer)?.mimeType).toBe(mime);
  });

  it.each([
    ['an executable', Buffer.from('MZ\x90\x00', 'binary')],
    ['HTML', Buffer.from('<html><script>')],
    [
      'a RIFF that is not WebP',
      Buffer.from('RIFF\x00\x00\x00\x00WAVEfmt ', 'binary'),
    ],
    ['an empty buffer', Buffer.alloc(0)],
    ['a truncated PNG header', Buffer.from([0x89, 0x50, 0x4e])],
  ])('rejects %s', (_name, buffer) => {
    expect(detectFileType(buffer)).toBeNull();
  });
});
