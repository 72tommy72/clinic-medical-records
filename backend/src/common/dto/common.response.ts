/** A set-password invitation was (or wasn't) emailed. */
export class InviteSentResponse {
  /** False when the account has no email or the email could not be sent. */
  inviteSent!: boolean;
}

export class RevokedSessionsResponse {
  /** Sessions signed out. */
  revoked!: number;
}
