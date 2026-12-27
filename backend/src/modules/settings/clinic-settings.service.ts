import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import type { Actor } from '../../common/types/authenticated-user';
import { ClinicSettings } from './clinic-settings.schema';
import {
  DEFAULT_RESCHEDULE_MODE,
  isRescheduleMode,
  RescheduleMode,
} from './reschedule-mode';

const KEY = 'default';

/** The clinic's own registration details, as printed on its documents. */
export interface ClinicIdentity {
  licenseNumber: string | null;
  taxRegistrationNumber: string | null;
  complianceStatementEn: string | null;
  complianceStatementAr: string | null;
}

const IDENTITY_FIELDS = [
  'licenseNumber',
  'taxRegistrationNumber',
  'complianceStatementEn',
  'complianceStatementAr',
] as const;

/** The clinic-wide settings, stored in Mongo so an admin can change them without a restart. */
@Injectable()
export class ClinicSettingsService {
  constructor(
    @InjectModel(ClinicSettings.name)
    private readonly settings: Model<ClinicSettings>,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** The clinic default: the stored value, else RESCHEDULE_MODE, else same_booking. */
  async rescheduleMode(): Promise<RescheduleMode> {
    const stored = await this.settings.findOne({ key: KEY }).lean<ClinicSettings>();
    if (stored && isRescheduleMode(stored.rescheduleMode)) return stored.rescheduleMode;
    const fromEnv = this.config.get('RESCHEDULE_MODE', { infer: true });
    return isRescheduleMode(fromEnv) ? fromEnv : DEFAULT_RESCHEDULE_MODE;
  }

  /** The stored registration numbers, or nulls when the clinic has not entered them. */
  async identity(): Promise<ClinicIdentity> {
    const stored = await this.settings.findOne({ key: KEY }).lean<ClinicSettings>();
    return {
      licenseNumber: stored?.licenseNumber ?? null,
      taxRegistrationNumber: stored?.taxRegistrationNumber ?? null,
      complianceStatementEn: stored?.complianceStatementEn ?? null,
      complianceStatementAr: stored?.complianceStatementAr ?? null,
    };
  }

  /** Sets any of the registration numbers; an empty string clears one. */
  async setIdentity(
    actor: Actor,
    patch: Partial<ClinicIdentity>,
  ): Promise<ClinicIdentity> {
    const $set: Record<string, unknown> = {
      updatedBy: new Types.ObjectId(actor.id),
    };
    for (const field of IDENTITY_FIELDS) {
      const value = patch[field];
      if (value !== undefined) $set[field] = value === '' ? null : value;
    }
    await this.settings.updateOne(
      { key: KEY },
      { $set, $setOnInsert: { key: KEY } },
      { upsert: true },
    );
    return this.identity();
  }

  async setRescheduleMode(actor: Actor, mode: RescheduleMode): Promise<RescheduleMode> {
    await this.settings.updateOne(
      { key: KEY },
      {
        $set: { rescheduleMode: mode, updatedBy: new Types.ObjectId(actor.id) },
        $setOnInsert: { key: KEY },
      },
      { upsert: true },
    );
    return mode;
  }
}
