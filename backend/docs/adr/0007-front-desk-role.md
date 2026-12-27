# ADR 0007 — A front-desk role without access to medical data

- Status: accepted
- Date: 2026-09-25

## Context

Clinics book most appointments by phone or at the desk. With three roles, the person at
the desk had to be an admin — with access to every diagnosis, the audit log, the trash and
user management — just to book and move appointments.

## Decision

- Add a `receptionist` role, created by admins (`POST /admin/receptionists`) with an
  emailed set-password code like doctors.
- Receptionists run the appointment book for every doctor (book with `patientId`,
  reschedule, cancel — the patient cut-off doesn't apply to staff), manage doctors' time off,
  and find or register patients through `/reception/patients`, which returns contact
  details only.
- They never reach clinical data. Every clinical route names its roles (`@Roles(...CLINICAL_ROLES)`),
  and services that list clinical records refuse other roles (`assertClinicalRole`), so a
  future role also starts with no access.
- Front-desk bookings create the same care relationship as a patient's booking (the doctor
  can prepare). To keep this from being used for lasting access, the relationship comes
  from scheduled or completed appointments only — not no-shows.

## Rejected alternatives

- **Fine-grained permissions (RBAC tables)**: flexible, but one clinic needs four stable
  roles; a permissions model adds screens, migrations and room for misconfiguration.
- **Admins at the desk**: gives the widest access to the most exposed workstation.
