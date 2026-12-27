import { getModelToken } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import type { Model } from 'mongoose';
import {
  Appointment,
  AppointmentStatus,
} from '../modules/appointments/schemas/appointment.schema';
import {
  ClaimStatus,
  Invoice,
  InvoiceStatus,
} from '../modules/billing/schemas/invoice.schema';
import {
  DiagnosticOrder,
  OrderStatus,
} from '../modules/diagnostics/schemas/diagnostic-order.schema';
import { MedicalVisit } from '../modules/medical-visits/schemas/medical-visit.schema';
import { Prescription } from '../modules/prescriptions/schemas/prescription.schema';
import { Session } from '../modules/sessions/schemas/session.schema';
import { User } from '../modules/users/schemas/user.schema';
import { createCliContext } from './bootstrap-cli';

interface PlanSummary {
  query: string;
  stages: string;
  indexes: string;
  docsExamined: number | string;
  returned: number | string;
  ms: number | string;
}

type Explain = {
  queryPlanner?: { winningPlan?: unknown };
  executionStats?: {
    totalDocsExamined?: number;
    nReturned?: number;
    executionTimeMillis?: number;
  };
};

function collect(plan: unknown, stages: string[], indexes: string[]): void {
  if (!plan || typeof plan !== 'object') return;
  const node = plan as Record<string, unknown>;
  if (typeof node.stage === 'string') stages.push(node.stage);
  if (typeof node.indexName === 'string') indexes.push(node.indexName);
  for (const key of ['inputStage', 'queryPlan'])
    collect(node[key], stages, indexes);
  if (Array.isArray(node.inputStages))
    node.inputStages.forEach((s) => collect(s, stages, indexes));
}

function summarize(query: string, explain: Explain): PlanSummary {
  const stages: string[] = [];
  const indexes: string[] = [];
  collect(explain.queryPlanner?.winningPlan, stages, indexes);
  return {
    query,
    stages: stages.join(' ← ') || 'n/a',
    indexes: indexes.join(', ') || '—',
    docsExamined: explain.executionStats?.totalDocsExamined ?? 'n/a',
    returned: explain.executionStats?.nReturned ?? 'n/a',
    ms: explain.executionStats?.executionTimeMillis ?? 'n/a',
  };
}

/**
 * npm run db:explain — prints the query plan of the application's hot queries.
 * Run after `npm run seed:demo -- --patients 5000 --appointments 100000`.
 * Target: an IXSCAN on every line and docsExamined close to returned.
 */
async function main(): Promise<void> {
  const app = await createCliContext();
  try {
    const appointments = app.get<Model<Appointment>>(
      getModelToken(Appointment.name),
    );
    const visits = app.get<Model<MedicalVisit>>(
      getModelToken(MedicalVisit.name),
    );
    const prescriptions = app.get<Model<Prescription>>(
      getModelToken(Prescription.name),
    );
    const users = app.get<Model<User>>(getModelToken(User.name));
    const sessions = app.get<Model<Session>>(getModelToken(Session.name));
    const invoices = app.get<Model<Invoice>>(getModelToken(Invoice.name));
    const orders = app.get<Model<DiagnosticOrder>>(
      getModelToken(DiagnosticOrder.name),
    );

    const sample = await appointments.findOne({ deletedAt: null }).lean();
    const sampleVisit = await visits.findOne({ deletedAt: null }).lean();
    if (!sample || !sampleVisit)
      throw new Error('Seed the database first (npm run seed:demo)');
    const day = DateTime.fromJSDate(sample.startsAt).startOf('day');
    const run = (q: { explain: (v: string) => Promise<unknown> }) =>
      q.explain('executionStats') as Promise<Explain>;

    const rows: PlanSummary[] = [
      summarize(
        'sessions: guard lookup by _id',
        await run(sessions.find({ _id: sample._id }).limit(1)),
      ),
      summarize(
        "appointments: doctor's day (doctor + startsAt range)",
        await run(
          appointments
            .find({
              doctor: sample.doctor,
              startsAt: {
                $gte: day.toJSDate(),
                $lt: day.plus({ days: 1 }).toJSDate(),
              },
              deletedAt: null,
            })
            .sort({ startsAt: 1 }),
        ),
      ),
      summarize(
        "appointments: patient's list (patient, newest first)",
        await run(
          appointments
            .find({ patient: sample.patient, deletedAt: null })
            .sort({ startsAt: -1 })
            .limit(20),
        ),
      ),
      summarize(
        'appointments: booked slots of a day (slot availability)',
        await run(
          appointments
            .find({
              doctor: sample.doctor,
              slotKey: { $exists: true },
              startsAt: {
                $gte: day.toJSDate(),
                $lte: day.plus({ days: 1 }).toJSDate(),
              },
            })
            .select('startsAt'),
        ),
      ),
      summarize(
        'appointments: reminders due tomorrow',
        await run(
          appointments.find({
            status: AppointmentStatus.Scheduled,
            startsAt: {
              $gte: day.toJSDate(),
              $lt: day.plus({ days: 1 }).toJSDate(),
            },
            reminderSentAt: null,
            deletedAt: null,
          }),
        ),
      ),
      summarize(
        'medicalvisits: patient history page',
        await run(
          visits
            .find({ patient: sampleVisit.patient, deletedAt: null })
            .sort({ createdAt: -1 })
            .limit(20),
        ),
      ),
      summarize(
        'prescriptions: by visit ids (history page)',
        await run(
          prescriptions.find({
            visit: { $in: [sampleVisit._id] },
            deletedAt: null,
          }),
        ),
      ),
      summarize(
        'users: prefix search on name',
        await run(users.find({ name: /^Omar/i }).select('_id').limit(500)),
      ),
      summarize(
        "invoices: a patient's invoices",
        await run(
          invoices
            .find({ patient: sample.patient })
            .sort({ issuedAt: -1, _id: -1 })
            .limit(20),
        ),
      ),
      summarize(
        'invoices: revenue range (issued in the last 30 days)',
        await run(
          invoices
            .find({
              issuedAt: { $gte: new Date(Date.now() - 30 * 86400_000) },
              status: { $ne: InvoiceStatus.Void },
            })
            .select('doctor total discount amountPaid issuedAt'),
        ),
      ),
      summarize(
        'invoices: claims waiting for the insurer (claims board)',
        await run(
          invoices
            .find({
              claim: { $ne: null },
              status: { $ne: InvoiceStatus.Void },
              'claim.status': ClaimStatus.Submitted,
            })
            .sort({ issuedAt: 1, _id: 1 })
            .limit(20),
        ),
      ),
      summarize(
        'invoices: one branch in a range (revenue by branch)',
        await run(
          invoices
            .find({
              branch: sample.branch ?? null,
              issuedAt: { $gte: new Date(Date.now() - 30 * 86400_000) },
            })
            .select('total amountPaid issuedAt'),
        ),
      ),
      summarize(
        "diagnosticorders: a patient's orders (results page)",
        await run(
          orders
            .find({ patient: sampleVisit.patient })
            .sort({ createdAt: -1, _id: -1 })
            .limit(20),
        ),
      ),
      summarize(
        "diagnosticorders: a doctor's orders waiting for results",
        await run(
          orders
            .find({
              doctor: sampleVisit.doctor,
              status: { $in: [OrderStatus.Ordered, OrderStatus.InProgress] },
            })
            .sort({ createdAt: -1 })
            .limit(20),
        ),
      ),
    ];
    console.table(rows);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
