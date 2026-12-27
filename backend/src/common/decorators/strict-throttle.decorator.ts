import { SetMetadata } from '@nestjs/common';

export const STRICT_THROTTLE_KEY = 'strictThrottle';

/**
 * Applies the stricter "auth" rate limit (AUTH_THROTTLE_LIMIT per minute per IP)
 * on top of the global one. Used on login, registration and password-reset routes.
 */
export const StrictThrottle = () => SetMetadata(STRICT_THROTTLE_KEY, true);
