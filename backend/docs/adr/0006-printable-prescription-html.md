# ADR 0006 — Printable prescriptions as HTML, not server-generated PDF

- Status: accepted
- Date: 2026-09-25

## Context

Patients need a prescription they can print or save as PDF. Names, instructions and notes
may be in Arabic. Server-side PDF libraries for Node (PDFKit and similar) do not handle
right-to-left text and Arabic shaping reliably without extra shaping and bidi work.

## Decision

`GET /prescriptions/:id/print` returns a self-contained, print-styled HTML page (A5, no
scripts, every value HTML-escaped, `dir="auto"` on free text). The browser renders any
script correctly and "Print → Save as PDF" produces the PDF.

## Consequences

- No PDF dependency; correct Arabic rendering.
- The API's Content-Security-Policy forbids scripts, so the page contains none.
- If a downloadable PDF generated on the server becomes a requirement (for example for
  emailing), use a headless-browser renderer on the same HTML rather than a PDF library.
