import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Paginated } from '../../common/dto/paginated';
import type { Actor } from '../../common/types/authenticated-user';
import {
  ListOnlinePaymentsQueryDto,
  ResolveOnlinePaymentDto,
} from './dto/online-payment.dto';
import {
  CheckoutResponse,
  OnlinePaymentResponse,
} from './dto/online-payment.response';
import { OnlinePaymentsService } from './online-payments.service';

/** Paying invoices online (Paymob). */
@ApiTags('Billing')
@Controller()
export class OnlinePaymentsController {
  constructor(private readonly payments: OnlinePaymentsService) {}

  /** Opens a checkout for the invoice's balance; send the browser to `checkoutUrl`. */
  @ApiBearerAuth()
  @Roles(Role.Patient, Role.Receptionist, Role.Admin)
  @Post('billing/invoices/:id/checkout')
  checkout(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<CheckoutResponse> {
    return this.payments.checkout(actor, id);
  }

  /** The invoice's online payment attempts, newest first. */
  @ApiBearerAuth()
  @Roles(Role.Patient, Role.Receptionist, Role.Admin)
  @Get('billing/invoices/:id/online-payments')
  listForInvoice(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<OnlinePaymentResponse[]> {
    return this.payments.listForInvoice(actor, id);
  }

  /** Admin: by status — `needs_review` lists payments taken with an unexpected amount. */
  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Get('billing/online-payments')
  @ApiPaginatedResponse(OnlinePaymentResponse)
  list(
    @CurrentUser() actor: Actor,
    @Query() query: ListOnlinePaymentsQueryDto,
  ): Promise<Paginated<OnlinePaymentResponse>> {
    return this.payments.list(actor, query);
  }

  /** Admin: closes a payment that needed review, saying what was done. */
  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Post('billing/online-payments/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ResolveOnlinePaymentDto,
  ): Promise<OnlinePaymentResponse> {
    return this.payments.resolve(actor, id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.Patient, Role.Receptionist, Role.Admin)
  @Get('billing/online-payments/:id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<OnlinePaymentResponse> {
    return this.payments.get(actor, id);
  }

  /** Paymob's transaction callback; its HMAC signature is checked. */
  @Public()
  @ApiExcludeEndpoint()
  @Post('payments/paymob/webhook')
  @HttpCode(HttpStatus.OK)
  async paymobWebhook(
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
  ): Promise<{ received: true }> {
    if (!(await this.payments.handleCallback(query, body)))
      throw new UnauthorizedException('Invalid signature');
    return { received: true };
  }
}
