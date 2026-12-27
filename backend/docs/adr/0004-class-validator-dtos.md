# ADR 0004 — One validation system: class-validator DTOs and a global ValidationPipe

- Status: accepted
- Date: 2026-09-25

## Context

The original code validated request bodies with Joi schemas while class-validator DTOs for
the same routes sat unused. The two had drifted apart, route parameters were not validated,
and the Joi pipe returned the original value, discarding defaults and conversions.

## Decision

- Request validation uses class-validator DTOs and one global `ValidationPipe` with
  `whitelist`, `forbidNonWhitelisted` and `transform`. Unknown fields are rejected with 400,
  which also blocks mass assignment of fields like `role`, `patient` or `user`.
- Route ids go through `ParseObjectIdPipe` (400 instead of a database CastError).
- Joi is kept only for validating environment variables at boot, where Nest's
  `ConfigModule` expects it.
- The `@nestjs/swagger` CLI plugin reads the same DTOs (and their JSDoc) to generate the
  OpenAPI document, so documentation cannot drift from validation.

## Consequences

- One place to change a rule; Swagger follows automatically.
- Ownership fields are never part of write DTOs; services take them from the caller.
