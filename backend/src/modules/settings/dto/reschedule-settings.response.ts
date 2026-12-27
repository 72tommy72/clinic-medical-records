import { IsIn } from 'class-validator';
import {
  DOCTOR_RESCHEDULE_MODES,
  DoctorRescheduleMode,
  RESCHEDULE_MODES,
  RescheduleMode,
} from '../reschedule-mode';

export class UpdateClinicRescheduleDto {
  @IsIn(RESCHEDULE_MODES as unknown as string[])
  mode!: RescheduleMode;
}

export class UpdateDoctorRescheduleDto {
  @IsIn(DOCTOR_RESCHEDULE_MODES as unknown as string[])
  mode!: DoctorRescheduleMode;
}

export class RescheduleSettingsResponse {
  /** What a doctor on `inherit` uses. */
  clinicDefault!: RescheduleMode;
  doctors!: {
    id: string;
    name: string;
    specialization: string;
    /** The doctor's own setting, or `inherit`. */
    mode: DoctorRescheduleMode;
    /** What a reschedule of this doctor's appointments will actually do. */
    effective: RescheduleMode;
  }[];
}
