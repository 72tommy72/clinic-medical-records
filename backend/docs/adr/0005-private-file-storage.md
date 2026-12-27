# ADR 0005 — Medical files in Cloudinary with authenticated delivery and signed URLs

- Status: accepted
- Date: 2026-09-25

## Context

Files were uploaded to Cloudinary with public delivery, so anyone holding a URL could read a
patient's scan forever; deleting a record left the file online; the Cloudinary id was never
stored; the upload endpoints had no authentication; and the MIME type came from the client.

## Decision

- Stay on Cloudinary (already integrated, streams from memory, CDN delivery) but upload with
  delivery type `authenticated`. Neither the file nor any transformed version of it has a
  public URL. (`private` was considered first, but it protects only the original: derived
  versions can be delivered publicly unless "Strict transformations" is enabled on the
  account.)
- Reads go through `GET /medical-files/:id/download`, which checks access, writes an audit
  entry and returns a signed download URL valid for `FILE_URL_TTL_SECONDS` (5 minutes).
- The type is detected from the file's first bytes (PDF, JPEG, PNG, WebP only); the client's
  MIME type and file name are not trusted.
- The storage reference (public id, resource type, format, delivery type) is saved with the
  record. Soft delete keeps the object so an admin can restore it; purging from the trash
  deletes it from Cloudinary.
- Storage sits behind a `FileStorage` abstraction; tests use an in-memory implementation.

## Rejected alternatives

- **AWS S3 with presigned URLs**: equivalent privacy, but a migration and a new vendor with
  no benefit unless the clinic already runs on AWS or has a data-residency requirement.
- **Streaming files through the API**: more bandwidth and memory on the API for no gain over
  short-lived signed URLs.
