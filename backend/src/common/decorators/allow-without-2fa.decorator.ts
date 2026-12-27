import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_2FA_KEY = 'allowWithoutTwoFactor';

/**
 * The route works for a signed-in user whose role must use two-factor
 * authentication but who hasn't turned it on yet (setting it up, reading the
 * profile, signing out). Every other route answers 403 until they do.
 */
export const AllowWithoutTwoFactor = () =>
  SetMetadata(ALLOW_WITHOUT_2FA_KEY, true);
