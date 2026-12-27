import {
  IsJWT,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** A 6-digit code from the authenticator app, or a recovery code like "7KQ2-M9XD". */
const CODE = /^(\d{6}|[A-Za-z0-9]{4}-?[A-Za-z0-9]{4})$/;

export class TwoFactorCodeDto {
  @IsString()
  @Matches(CODE, {
    message: 'code must be a 6-digit code or a recovery code',
  })
  code!: string;
}

export class PasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class PasswordAndCodeDto extends TwoFactorCodeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class TwoFactorLoginDto extends TwoFactorCodeDto {
  /** From the sign-in response when `twoFactorRequired` is true. */
  @IsJWT()
  challengeToken!: string;
}

/** Sign-in answer for accounts with two-factor authentication: send the code next. */
export class TwoFactorChallengeResponse {
  twoFactorRequired!: true;
  /** Pass to POST /auth/login/2fa together with the code. */
  challengeToken!: string;
  /** Seconds the challenge stays valid. */
  expiresIn!: number;
}

export class TwoFactorSetupResponse {
  /** Base32 secret, for typing into the app by hand. */
  secret!: string;
  /** otpauth:// URI to render as a QR code. */
  otpauthUri!: string;
}

export class RecoveryCodesResponse {
  /** Shown once. Each works one time when the authenticator app is not at hand. */
  recoveryCodes!: string[];
}
