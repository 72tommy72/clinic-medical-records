import { applyDecorators } from '@nestjs/common';
import {
  IsString,
  Matches,
  MinLength,
  ValidateBy,
  ValidationOptions,
} from 'class-validator';
import { MAX_PASSWORD_BYTES } from '../../modules/security/password.service';

function MaxBytes(max: number, options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'maxBytes',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
        defaultMessage: () => `$property must be at most ${max} bytes`,
      },
    },
    options,
  );
}

/** Password policy: 8+ characters, at least one letter and one digit, at most 72 bytes (bcrypt limit). */
export function IsStrongPassword() {
  return applyDecorators(
    IsString(),
    MinLength(8),
    MaxBytes(MAX_PASSWORD_BYTES),
    Matches(/[A-Za-z؀-ۿ]/, { message: '$property must contain a letter' }),
    Matches(/\d/, { message: '$property must contain a digit' }),
  );
}
