import { IsOptional, IsString, MaxLength } from 'class-validator';

/** What the clinic prints about itself: its registrations and the compliance line. */
export class ClinicIdentityResponse {
  /** Ministry of health facility licence (MOH-EG-99420); null when not entered. */
  licenseNumber!: string | null;
  /** Commercial / tax registration number (713-290-481); null when not entered. */
  taxRegistrationNumber!: string | null;
  /** The compliance line printed at the foot of an English document. */
  complianceStatementEn!: string | null;
  /** The same line for an Arabic document. */
  complianceStatementAr!: string | null;
}

export class UpdateClinicIdentityDto {
  /** An empty string clears the field. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  licenseNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  taxRegistrationNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  complianceStatementEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  complianceStatementAr?: string;
}
