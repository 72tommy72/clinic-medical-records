export type DetectedFileType =
  | { kind: 'pdf'; mimeType: 'application/pdf'; extension: 'pdf' }
  | { kind: 'image'; mimeType: 'image/jpeg'; extension: 'jpg' }
  | { kind: 'image'; mimeType: 'image/png'; extension: 'png' }
  | { kind: 'image'; mimeType: 'image/webp'; extension: 'webp' };

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  return (
    buffer.length >= offset + bytes.length &&
    bytes.every((b, i) => buffer[offset + i] === b)
  );
}

/**
 * Identifies an upload from its first bytes (magic numbers), ignoring the
 * client-supplied MIME type, which can be anything. Only the formats the clinic
 * accepts are recognised; everything else returns null.
 */
export function detectFileType(buffer: Buffer): DetectedFileType | null {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { kind: 'pdf', mimeType: 'application/pdf', extension: 'pdf' };
  }
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) {
    return { kind: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (startsWith(buffer, PNG)) {
    return { kind: 'image', mimeType: 'image/png', extension: 'png' };
  }
  if (
    startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { kind: 'image', mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}
