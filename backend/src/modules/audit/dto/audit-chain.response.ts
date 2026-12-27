import { ApiProperty } from '@nestjs/swagger';

/** The first entry that does not verify, with why it failed. */
export class AuditChainBreak {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  seq!: number;

  @ApiProperty()
  at!: Date;

  @ApiProperty({ enum: ['hash_mismatch', 'broken_link', 'sequence_gap'] })
  reason!: 'hash_mismatch' | 'broken_link' | 'sequence_gap';
}

export class AuditChainReport {
  @ApiProperty()
  valid!: boolean;

  @ApiProperty()
  checked!: number;

  @ApiProperty()
  chained!: number;

  @ApiProperty()
  unchained!: number;

  @ApiProperty({ type: AuditChainBreak, nullable: true })
  firstBreak!: AuditChainBreak | null;
}
