import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The faces the app itself ships (`frontend/public/fonts`), embedded in a printed
 * document as data: URIs. A print page is served from the API's own origin or saved to
 * disk and opened later, where a `/fonts/...` URL resolves to nothing, so the document
 * would otherwise fall back to whatever face the reader's machine happens to have —
 * and an Arabic invoice would print in Tahoma instead of the clinic's own face.
 *
 * The bytes are read once and kept for the life of the process; the encoded CSS is
 * around 300 KB, which is nothing next to a page that prints a few times a day.
 */
const FACES: ReadonlyArray<{ family: string; weight: number; file: string }> = [
  { family: 'IBM Plex Sans Arabic', weight: 400, file: 'plex-arabic-400.woff2' },
  { family: 'IBM Plex Sans Arabic', weight: 600, file: 'plex-arabic-600.woff2' },
  { family: 'IBM Plex Sans Arabic', weight: 700, file: 'plex-arabic-700.woff2' },
  { family: 'Inter', weight: 400, file: 'inter-400-latin.woff2' },
  { family: 'Inter', weight: 600, file: 'inter-600-latin.woff2' },
];

/**
 * The document's face: the app's Latin face, then its Arabic face, then the system
 * faces a machine that has neither still prints something readable. A face that lacks
 * a glyph (the Arabic subset has no Latin letters) hands that character to the next
 * one in the list, so one stack serves both languages.
 */
export const PRINT_FONT_STACK =
  '"Inter", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

let cached: string | null = null;

/** `@font-face` rules for the shipped faces; empty when the files are not installed. */
export function printFontFaces(): string {
  if (cached !== null) return cached;
  const rules: string[] = [];
  for (const face of FACES) {
    try {
      const data = readFileSync(join(__dirname, 'fonts', face.file)).toString(
        'base64',
      );
      rules.push(
        `@font-face{font-family:'${face.family}';font-style:normal;font-weight:${face.weight};font-display:block;` +
          `src:url(data:font/woff2;base64,${data}) format('woff2');}`,
      );
    } catch {
      // Assets not shipped with this build: the document keeps the system faces.
    }
  }
  cached = rules.join('\n');
  return cached;
}
