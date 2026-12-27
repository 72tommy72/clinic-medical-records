import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsISO8601,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { Trim } from '../../../common/validation/profile.validators';
import {
  CommaList,
  QueryBoolean,
} from '../../../common/validation/query.transforms';
import { OrderStatus } from '../schemas/diagnostic-order.schema';
import { TEST_TYPES, type TestType } from '../schemas/diagnostic-test.schema';

const toBoolean = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  );

export class CreateDiagnosticTestDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  code?: string;

  @IsIn(TEST_TYPES)
  type!: TestType;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  unit?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  referenceLow?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  referenceHigh?: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  referenceText?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  criticalLow?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  criticalHigh?: number;

  /** The price-list item billed for this test. */
  @IsOptional()
  @IsMongoId()
  billingServiceId?: string;
}

export class UpdateDiagnosticTestDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  code?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  unit?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  referenceLow?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  referenceHigh?: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  referenceText?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  criticalLow?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  criticalHigh?: number;

  /** The price-list item billed for this test; null unlinks it. */
  @IsOptional()
  @IsMongoId()
  billingServiceId?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ListDiagnosticTestsQueryDto {
  @IsOptional()
  @IsIn(TEST_TYPES)
  type?: TestType;

  /** Admins: include retired tests. */
  @IsOptional()
  @toBoolean()
  @IsBoolean()
  includeInactive?: boolean;
}

export class CreateOrderDto {
  /** A visit the ordering doctor wrote; the patient comes from it. */
  @IsMongoId()
  visitId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsMongoId({ each: true })
  testIds!: string[];

  @IsOptional()
  @IsIn(['routine', 'urgent'])
  priority?: 'routine' | 'urgent';

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  clinicalNotes?: string;
}

export class RecordResultDto {
  /**
   * As reported: "7.2", "Negative"… Numbers are flagged against the test's range.
   * Optional with a report (imaging), but always text when given.
   */
  @ValidateIf((o: RecordResultDto) => !o.report || o.value !== undefined)
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  value?: string;

  /** When the result isn't a number (or the test has no range): is it abnormal? */
  @IsOptional()
  @IsBoolean()
  abnormal?: boolean;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  comment?: string;

  /** Imaging: the written report. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(10000)
  report?: string;

  /** Scans or lab sheets already uploaded to the order's visit. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsMongoId({ each: true })
  fileIds?: string[];
}

export class CancelOrderDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  reason!: string;
}

export const ORDER_SORTS = ['newest', 'oldest', 'urgent_first'] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export class ListOrdersQueryDto extends PaginationQueryDto {
  /**
   * Doctors: a patient they treat (otherwise the orders they placed). Lab staff and
   * admins: any patient.
   */
  @IsOptional()
  @IsMongoId()
  patientId?: string;

  @IsOptional()
  @IsMongoId()
  visitId?: string;

  /** One status or several, comma-separated (`ordered,in_progress`). */
  @IsOptional()
  @CommaList()
  @IsEnum(OrderStatus, { each: true })
  status?: OrderStatus[];

  /** Shortcut for the work list: ordered or in progress. */
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  open?: boolean;

  @IsOptional()
  @IsIn(['routine', 'urgent'])
  priority?: 'routine' | 'urgent';

  /** Orders that include this test. */
  @IsOptional()
  @IsMongoId()
  testId?: string;

  /** Ordered on or after (ISO date or date-time; a date is a day in the clinic's timezone). */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** Ordered before (exclusive). */
  @IsOptional()
  @IsISO8601()
  to?: string;

  /** `urgent_first`: urgent orders first, then the oldest first (the lab's work list). */
  @IsOptional()
  @IsIn(ORDER_SORTS)
  sort: OrderSort = 'newest';
}

/** Multipart form fields sent with the `file` part of an order upload. */
export class UploadOrderFileDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  description?: string;
}

export class ResultsQueryDto extends PaginationQueryDto {
  /** One test's results over time (for a trend chart). */
  @IsOptional()
  @IsMongoId()
  testId?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}
