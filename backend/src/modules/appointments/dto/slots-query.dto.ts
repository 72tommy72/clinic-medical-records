import { Matches } from 'class-validator';

export class SlotsQueryDto {
  /** Day in the clinic's timezone, YYYY-MM-DD. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date!: string;
}
