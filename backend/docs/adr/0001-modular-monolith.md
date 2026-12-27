# ADR 0001 — Stay a modular monolith

- Status: accepted
- Date: 2026-09-25

## Context

The inherited code was a NestJS app with one module per entity. The audit found the module
layout sound; the defects were in dependency wiring, identity modelling and authorization
rules. The workload is one clinic: a few doctors, thousands of patients, tens of
thousands of appointments a year, one MongoDB database, one team.

## Decision

Keep a single NestJS application with feature modules. Tighten it instead of re-layering it:

- each module owns its schema and exposes a service; other modules import the service,
  never the collection;
- modules form an acyclic graph (see `docs/ARCHITECTURE.md`); HTTP facades that combine
  several areas (`patient-records`, `admin`) sit on top;
- cross-cutting concerns are global: authentication guard, roles guard, validation pipe,
  exception filter, request logging;
- infrastructure (email, file storage, error reporting) sits behind injectable services so
  tests replace it.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| Clean / hexagonal architecture with ports for every repository | Adds a layer of interfaces around Mongoose with no second implementation in sight; the bugs were never about layering |
| Microservices | One team, one database, ~5k lines; distributed transactions and deployment cost for no benefit |
| Message broker (RabbitMQ, Kafka) or BullMQ | The only asynchronous work is a daily reminder email run, handled by an in-process cron with an atomic claim per appointment |
| Redis cache | No hot shared read path; responses are per-user sensitive data |

## Consequences

- Simple to run: one container plus MongoDB.
- Module boundaries must be kept by review: a module never registers another module's
  schema.
- If load grows, the first steps are indexes and pagination (done), then horizontal scaling
  of the stateless API; the reminder job is already safe to run on several instances.
