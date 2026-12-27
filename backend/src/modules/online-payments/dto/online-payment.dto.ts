import {
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { Trim } from '../../../common/validation/profile.validators';
import { OnlinePaymentStatus } from '../schemas/online-payment.schema';

export class ListOnlinePaymentsQueryDto extends PaginationQueryDto {
  /** `needs_review`: payments the gateway reported with a different amount. */
  @IsOptional()
  @IsEnum(OnlinePaymentStatus)
  status?: OnlinePaymentStatus;

  @IsOptional()
  @IsMongoId()
  invoiceId?: string;
}

export class ResolveOnlinePaymentDto {
  /** What was done (recorded the right amount at the desk, refunded at the provider…). */
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  note!: string;
}
