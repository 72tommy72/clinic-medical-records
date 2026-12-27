import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

/**
 * The clinic's medical record numbers.
 *
 * A patient is given one at registration, from a counter in the database rather than
 * from a position in a list, so two registrations at the same moment can never share a
 * number and a deleted patient never frees one for reuse. The unique index on
 * `patients.medicalRecordNumber` is the second line of defence.
 */
export const MRN_PREFIX = 'MRN-';
/** The first number issued; the demo clinic already had records before this build. */
export const MRN_FIRST = 1001;
export const MRN_COUNTER_ID = 'patient-mrn';

export const formatMrn = (sequence: number): string =>
  `${MRN_PREFIX}${String(sequence).padStart(6, '0')}`;

/** MRN-001042 to 1042, or null when the value is not one of ours. */
export const parseMrn = (value: string | null | undefined): number | null => {
  const match = /^MRN-(\d{1,9})$/.exec((value ?? '').trim().toUpperCase());
  return match ? Number(match[1]) : null;
};

@Injectable()
export class MedicalRecordNumbers {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private get counters() {
    return this.connection.collection<{ _id: string; seq: number }>('counters');
  }

  /** The next unused number. Atomic: concurrent registrations get different ones. */
  async next(): Promise<string> {
    const counter = await this.counters.findOneAndUpdate(
      { _id: MRN_COUNTER_ID },
      [{ $set: { seq: { $add: [{ $ifNull: ['$seq', MRN_FIRST - 1] }, 1] } } }],
      { upsert: true, returnDocument: 'after' },
    );
    const seq = counter?.seq;
    if (typeof seq !== 'number')
      throw new Error('The medical record number counter did not advance');
    return formatMrn(seq);
  }

  /** Moves the counter to at least `sequence`, so backfilled numbers are never reissued. */
  async raiseTo(sequence: number): Promise<void> {
    await this.counters.updateOne(
      { _id: MRN_COUNTER_ID },
      { $max: { seq: sequence } },
      { upsert: true },
    );
  }
}
