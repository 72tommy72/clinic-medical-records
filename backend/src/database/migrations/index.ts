import type { mongo } from 'mongoose';

type Db = mongo.Db;
import { m20260925_01_mergeAuthsIntoUsers } from './20260925-01-merge-auths-into-users';
import { m20260925_02_reshapeAppointmentsAndDoctors } from './20260925-02-reshape-appointments-and-doctors';
import { m20260925_03_oneProfilePerAccount } from './20260925-03-one-profile-per-account';
import { m20260926_04_notificationPreferences } from './20260926-04-notification-preferences';
import { m20260927_05_billingAndFrontDeskFields } from './20260927-05-billing-and-front-desk-fields';
import { m20260928_06_branchesInsuranceChannels } from './20260928-06-branches-insurance-channels';
import { m20261003_07_accountsResultsClaims } from './20261003-07-accounts-results-claims';

export interface Migration {
  /** Sortable, unique id; also the file name. */
  id: string;
  description: string;
  up(db: Db): Promise<void>;
}

/** Applied in this order, each exactly once (tracked in the `migrations` collection). */
export const MIGRATIONS: Migration[] = [
  m20260925_01_mergeAuthsIntoUsers,
  m20260925_02_reshapeAppointmentsAndDoctors,
  m20260925_03_oneProfilePerAccount,
  m20260926_04_notificationPreferences,
  m20260927_05_billingAndFrontDeskFields,
  m20260928_06_branchesInsuranceChannels,
  m20261003_07_accountsResultsClaims,
];
