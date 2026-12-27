# ADR 0015 — Lab and imaging orders with structured results

- Status: accepted
- Date: 2026-09-28
- Updated by [ADR 0017](0017-lab-staff-and-held-results.md): lab staff enter results, result files are held until the order is complete, and the ordering doctor is alerted.

## Context

Lab and imaging results arrived as uploaded PDFs: not searchable, not flagged, no trend,
and the patient saw a half-finished panel as soon as one sheet was uploaded.

## Decision

- A **test catalog** (admin): lab or imaging, unit, reference range (or text), critical
  limits, and the price-list item it bills. Tests are retired, not deleted.
- The doctor who wrote a visit **orders** tests on it (priority, clinical notes). Each item
  keeps a **snapshot** of the test's name, unit and ranges, so later catalog edits don't
  change old results.
- **Results** per item: a value (text, with its number when it is one), a flag (`normal`,
  `low`, `high`, `critical_low`, `critical_high`, or `abnormal` chosen by the doctor when
  there is no number or range), a comment, a report (imaging) and files of the visit.
  Written by the ordering doctor or an admin; corrections allowed. The result and the
  order's step (`in_progress`) are written together; whoever enters the last result
  completes the order (only `in_progress → completed`, so concurrent entries can't undo
  it).
- **Patients see results only when the order is complete**, everywhere (order, history,
  trend, export — including an export an admin makes for them), and are told once
  (`resultsNotifiedAt` claimed atomically), without the results in the message.
- An order with results can't be cancelled (the results would vanish); a test that can't
  be done is entered as "Not performed".
- Numbers with a comma before exactly three digits ("250,000") are ambiguous (thousands
  separator or decimal comma) and are not read as numbers: no automatic flag rather than a
  wrong one.
- Billing an order uses its tests' price-list items, one invoice per order (`orderKey`).

## Rejected alternatives

- **HL7/FHIR interfaces with lab machines**: the clinic's labs send results on paper or
  PDF; structured entry comes first. The item/result model maps onto FHIR
  `ServiceRequest`/`Observation` if an interface is added later.
- **Units conversion**: results keep their unit; a trend point carries its unit.
