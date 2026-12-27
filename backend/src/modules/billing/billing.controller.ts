import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { BillingServicesService } from './billing-services.service';
import {
  BillableOrdersQueryDto,
  ClaimDecisionDto,
  ClaimPaymentDto,
  ClaimsSummaryQueryDto,
  CreateBillingServiceDto,
  CreateInvoiceDto,
  DeskReportQueryDto,
  ListClaimsQueryDto,
  ReopenClaimDto,
  SubmitClaimDto,
  WriteOffClaimDto,
  ListBillingServicesQueryDto,
  ListInvoicesQueryDto,
  PaymentDto,
  RefundDto,
  RevenueExportQueryDto,
  RevenueQueryDto,
  UpdateBillingServiceDto,
  VoidInvoiceDto,
} from './dto/billing.dto';
import {
  BillableOrderResponse,
  BillingServiceResponse,
  ClaimsSummaryResponse,
  DeskReportResponse,
  InvoicePreviewResponse,
  InvoiceResponse,
  RevenueResponse,
} from './dto/billing.response';
import {
  CreateInsurerDto,
  UpdateInsurerDto,
} from '../insurance/dto/insurance.dto';
import { InsurerResponse } from '../insurance/dto/insurance.response';
import { InsurersService } from '../insurance/insurers.service';
import { InvoicesService } from './invoices.service';
import { RevenueService } from './revenue.service';

/** The price list: the front desk reads it, admins edit it. */
@ApiTags('Billing')
@ApiBearerAuth()
@Controller('billing/services')
export class BillingServicesController {
  constructor(private readonly services: BillingServicesService) {}

  @Roles(Role.Receptionist, Role.Admin)
  @Get()
  @ApiPaginatedResponse(BillingServiceResponse)
  list(
    @Query() query: ListBillingServicesQueryDto,
  ): Promise<Paginated<BillingServiceResponse>> {
    return this.services.list(query);
  }

  @Roles(Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateBillingServiceDto,
  ): Promise<BillingServiceResponse> {
    return this.services.create(actor, dto);
  }

  @Roles(Role.Admin)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateBillingServiceDto,
  ): Promise<BillingServiceResponse> {
    return this.services.update(actor, id, dto);
  }
}

/**
 * Invoices. All amounts are integers in the currency's minor unit (see GET /clinic).
 * Patients read their own; a doctor reads the invoices of the patients they treat
 * (404 for anyone else's, enforced by the scope below); the front desk bills and
 * records payments; admins also refund and void.
 */
@ApiTags('Billing')
@ApiBearerAuth()
@Controller('billing/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  /**
   * What the invoice would come to (lines, VAT, insurance split), nothing saved;
   * `existingInvoice` names the invoice already billing the appointment or order.
   */
  @Roles(Role.Receptionist, Role.Admin)
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateInvoiceDto,
  ): Promise<InvoicePreviewResponse> {
    return this.invoices.preview(actor, dto);
  }

  /**
   * Bills a patient; with only `appointmentId`, the doctor's consultation fee is used.
   * 409 with `details: { invoiceId, number }` when it is already billed.
   */
  @Roles(Role.Receptionist, Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateInvoiceDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.create(actor, dto);
  }

  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Get()
  @ApiPaginatedResponse(InvoiceResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListInvoicesQueryDto,
  ): Promise<Paginated<InvoiceResponse>> {
    return this.invoices.list(actor, query);
  }

  /** The same list as a CSV file for a spreadsheet (declared before `:id`). */
  @Roles(Role.Receptionist, Role.Admin)
  @Get('export.csv')
  @ApiProduces('text/csv')
  exportCsv(
    @CurrentUser() actor: Actor,
    @Query() query: ListInvoicesQueryDto,
  ): Promise<StreamableFile> {
    return this.invoices.exportCsv(actor, query);
  }

  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<InvoiceResponse> {
    return this.invoices.get(actor, id);
  }

  /** Printable invoice / receipt (HTML; the browser saves it as PDF). */
  @Roles(Role.Patient, Role.Doctor, Role.Receptionist, Role.Admin)
  @Get(':id/print')
  @ApiProduces('text/html')
  async print(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const html = await this.invoices.printHtml(actor, id);
    // Set only on success, so an error keeps its JSON content type.
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return html;
  }

  /** Money received at the desk (cash, card, wallet, transfer) or online. */
  @Roles(Role.Receptionist, Role.Admin)
  @Post(':id/payments')
  @HttpCode(HttpStatus.OK)
  pay(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: PaymentDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.recordPayment(actor, id, dto);
  }

  @Roles(Role.Admin)
  @Post(':id/refunds')
  @HttpCode(HttpStatus.OK)
  refund(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: RefundDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.refund(actor, id, dto);
  }

  /** The claim was sent to the insurer. */
  @Roles(Role.Admin)
  @Post(':id/claim/submit')
  @HttpCode(HttpStatus.OK)
  submitClaim(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SubmitClaimDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.submitClaim(actor, id, dto);
  }

  /** The insurer's decision; what it declines becomes the patient's to pay. */
  @Roles(Role.Admin)
  @Post(':id/claim/decision')
  @HttpCode(HttpStatus.OK)
  decideClaim(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ClaimDecisionDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.decideClaim(actor, id, dto);
  }

  /**
   * Money received from the insurer for this claim; with `correction`, reverses an
   * insurer payment recorded by mistake.
   */
  @Roles(Role.Admin)
  @Post(':id/claim/payments')
  @HttpCode(HttpStatus.OK)
  payClaim(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ClaimPaymentDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.recordClaimPayment(actor, id, dto);
  }

  /** The insurer reconsiders a rejected or partly approved claim (submitted again). */
  @Roles(Role.Admin)
  @Post(':id/claim/reopen')
  @HttpCode(HttpStatus.OK)
  reopenClaim(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ReopenClaimDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.reopenClaim(actor, id, dto);
  }

  /** The insurer won't pay the rest: written off, or moved to the patient (`chargePatient`). */
  @Roles(Role.Admin)
  @Post(':id/claim/write-off')
  @HttpCode(HttpStatus.OK)
  writeOffClaim(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: WriteOffClaimDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.writeOffClaim(actor, id, dto);
  }

  /** Only for invoices with nothing paid (refund first); the patient is told. */
  @Roles(Role.Admin)
  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  void(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: VoidInvoiceDto,
  ): Promise<InvoiceResponse> {
    return this.invoices.void(actor, id, dto.reason);
  }
}

/** Lab and imaging orders waiting to be billed (prices only, never results). */
@ApiTags('Billing')
@ApiBearerAuth()
@Roles(Role.Receptionist, Role.Admin)
@Controller('billing/billable-orders')
export class BillableOrdersController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list(
    @CurrentUser() actor: Actor,
    @Query() query: BillableOrdersQueryDto,
  ): Promise<BillableOrderResponse[]> {
    return this.invoices.billableOrders(actor, query.patientId);
  }
}

/** Insurance claims across invoices (admin back office). */
@ApiTags('Billing')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('billing/claims')
export class ClaimsController {
  constructor(private readonly invoices: InvoicesService) {}

  /** Claims by status: claimed, approved, paid, due, declined and written off. */
  @Get('summary')
  summary(
    @CurrentUser() actor: Actor,
    @Query() query: ClaimsSummaryQueryDto,
  ): Promise<ClaimsSummaryResponse> {
    return this.invoices.claimsSummary(actor, query);
  }

  /** Oldest first: the order they are usually worked through. */
  @Get()
  @ApiPaginatedResponse(InvoiceResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListClaimsQueryDto,
  ): Promise<Paginated<InvoiceResponse>> {
    return this.invoices.listClaims(actor, query);
  }

  /** The claims as a CSV file (for an insurer's statement). */
  @Get('export.csv')
  @ApiProduces('text/csv')
  exportCsv(
    @CurrentUser() actor: Actor,
    @Query() query: ListClaimsQueryDto,
  ): Promise<StreamableFile> {
    return this.invoices.exportClaimsCsv(actor, query);
  }
}

/** Insurance companies: the front desk picks from the list, admins keep it. */
@ApiTags('Billing')
@ApiBearerAuth()
@Controller('billing/insurers')
export class InsurersController {
  constructor(
    private readonly insurers: InsurersService,
    private readonly invoices: InvoicesService,
  ) {}

  /** Admins also see retired insurers and each one's patients, open claims and amount due. */
  @Roles(Role.Receptionist, Role.Admin)
  @Get()
  async list(@CurrentUser() actor: Actor): Promise<InsurerResponse[]> {
    const admin = actor.role === Role.Admin;
    const rows = await this.insurers.list(admin);
    return admin ? this.invoices.insurersWithTotals(rows) : rows;
  }

  @Roles(Role.Admin)
  @Post()
  create(
    @CurrentUser() actor: Actor,
    @Body() dto: CreateInsurerDto,
  ): Promise<InsurerResponse> {
    return this.insurers.create(actor, dto);
  }

  @Roles(Role.Admin)
  @Patch(':id')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateInsurerDto,
  ): Promise<InsurerResponse> {
    return this.insurers.update(actor, id, dto);
  }
}

/** The front desk's cash-up: one day's money by cashier and method. */
@ApiTags('Billing')
@ApiBearerAuth()
@Roles(Role.Receptionist, Role.Admin)
@Controller('billing/reports/desk')
export class DeskReportController {
  constructor(private readonly revenue: RevenueService) {}

  /** Receptionists get their own entries; admins everyone's (or `cashierId`). */
  @Get()
  report(
    @CurrentUser() actor: Actor,
    @Query() query: DeskReportQueryDto,
  ): Promise<DeskReportResponse> {
    return this.revenue.deskReport(actor, query);
  }
}

@ApiTags('Billing')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('billing/reports')
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}

  /** Billed, collected, outstanding; money received by method, doctor and day. */
  @Get('revenue')
  report(@Query() query: RevenueQueryDto): Promise<RevenueResponse> {
    return this.revenue.report(query);
  }

  /** One of the report's tables as CSV: by day (default), doctor, branch, method or insurer. */
  @Get('revenue/export.csv')
  @ApiProduces('text/csv')
  exportCsv(
    @CurrentUser() actor: Actor,
    @Query() query: RevenueExportQueryDto,
  ): Promise<StreamableFile> {
    return this.revenue.exportCsv(actor, query);
  }
}
