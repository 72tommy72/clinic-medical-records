import { BranchResponse } from '../../branches/dto/branch.response';

/** Public settings a frontend needs before anyone signs in. */
export class ClinicInfoResponse {
  name!: string;
  timezone!: string;
  /** ISO 4217; every amount in the API is in its minor unit. */
  currency!: string;
  /** Digits after the decimal point for the currency (2 for EGP: 35000 = 350.00). */
  currencyDecimals!: number;
  defaultLanguage!: 'en' | 'ar';
  languages!: Array<'en' | 'ar'>;
  cancellationCutoffHours!: number;
  bookingHorizonDays!: number;
  /** SMS or WhatsApp messages are on. */
  textMessagesEnabled!: boolean;
  /** Which channels the clinic uses; patients choose SMS or WhatsApp when both are on. */
  messaging!: {
    sms: boolean;
    whatsapp: boolean;
    push: boolean;
    defaultPhoneChannel: 'sms' | 'whatsapp';
  };
  /** Patients can pay invoices online. */
  onlinePayments!: boolean;
  /** The online payment gateway ('none' when online payment is off). */
  paymentProvider!: 'none' | 'paymob';
  /** VAT rate on taxable items, in percent (0: no tax). */
  taxRatePercent!: number;
  /** What moving an appointment does here; a doctor can override it. */
  rescheduleMode!: 'same_booking' | 'rebook' | 'priority_new_booking';
  /** Ministry of health facility licence, printed on prescriptions and record exports. */
  licenseNumber!: string | null;
  /** Commercial / tax registration number. */
  taxRegistrationNumber!: string | null;
  /** The compliance line at the foot of an English document. */
  complianceStatementEn!: string | null;
  /** The same line for an Arabic document. */
  complianceStatementAr!: string | null;
  /** Active branches (empty for a clinic with one location). */
  branches!: BranchResponse[];
}
