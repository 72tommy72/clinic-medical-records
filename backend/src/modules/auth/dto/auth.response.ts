import { MeResponse } from '../../users/dto/user.response';

export class AuthTokensResponse {
  accessToken!: string;
  /** Rotated on every refresh; presenting an old one revokes the session. */
  refreshToken!: string;
  tokenType!: 'Bearer';
  /** Access token lifetime in seconds. */
  expiresIn!: number;
  /**
   * The account's role must use two-factor authentication and it isn't on: only
   * the setup routes, GET /users/me and sign-out work until it is.
   */
  twoFactorSetupRequired!: boolean;
  user!: MeResponse;
}

export class MessageResponse {
  message!: string;
}

export class StreamTicketResponse {
  /** Pass as `?ticket=` when opening the event stream. */
  ticket!: string;
  /** Seconds until it stops working. */
  expiresIn!: number;
}
