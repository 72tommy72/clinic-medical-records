import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import {
  GatewayError,
  PaymentGateway,
  TransactionEvent,
} from '../../infrastructure/payments/payment-gateway';
import { AuditService } from '../audit/audit.service';
import { InvoicesService } from '../billing/invoices.service';
import { InvoiceStatus } from '../billing/schemas/invoice.schema';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';
import {
  ListOnlinePaymentsQueryDto,
  ResolveOnlinePaymentDto,
} from './dto/online-payment.dto';
import {
  CheckoutResponse,
  OnlinePaymentResponse,
} from './dto/online-payment.response';
import {
  OnlinePayment,
  OnlinePaymentStatus,
} from './schemas/online-payment.schema';

type OnlinePaymentLean = OnlinePayment & { _id: Types.ObjectId };

/**
 * Online payment of an invoice's balance: opens the gateway's checkout, and turns the
 * gateway's verified callback into a payment on the invoice (once, however often the
 * gateway repeats it).
 */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger(OnlinePaymentsService.name);
  private readonly apiUrl: string;
  private readonly returnUrl: string;
  private readonly ttlMinutes: number;
  private readonly clinicName: string;

  constructor(
    @InjectModel(OnlinePayment.name)
    private readonly payments: Model<OnlinePayment>,
    private readonly gateway: PaymentGateway,
    private readonly invoices: InvoicesService,
    private readonly patients: PatientsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    const appUrl = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
    this.apiUrl = `${appUrl}/api/v1`;
    this.returnUrl =
      config.get('FRONTEND_URL', { infer: true }).replace(/\/+$/, '') || appUrl;
    this.ttlMinutes = config.get('PAYMENT_CHECKOUT_TTL_MINUTES', {
      infer: true,
    });
    this.clinicName = config.get('CLINIC_NAME', { infer: true });
  }

  /** A checkout for the invoice's whole balance. */
  async checkout(actor: Actor, invoiceId: string): Promise<CheckoutResponse> {
    if (!this.gateway.isEnabled())
      throw new ServiceUnavailableException('Online payment is not available');
    const invoice = await this.invoices.getForCheckout(actor, invoiceId);
    if (invoice.status === InvoiceStatus.Void)
      throw new ConflictException('The invoice is void');
    const amount = this.invoices.balance(invoice);
    if (amount <= 0)
      throw new ConflictException('Nothing is owed on this invoice');
    const [patient] = await this.patients.findByIds([invoice.patient]);
    const owner = patient
      ? await this.users.findById(patient.user.toString())
      : null;
    if (!owner) throw new NotFoundException('Patient not found');

    const id = new Types.ObjectId();
    const reference = `op_${id.toString()}`;
    const expiresAt = new Date(Date.now() + this.ttlMinutes * 60_000);
    let session: Awaited<ReturnType<PaymentGateway['createCheckout']>>;
    try {
      session = await this.gateway.createCheckout({
        reference,
        amount,
        currency: invoice.currency,
        // Shown on the gateway's page: the clinic and the invoice number read the same
        // in any language.
        description: `${this.clinicName} · ${invoice.number}`,
        customer: {
          name: owner.name,
          // Paymob requires one; patients registered without email pay via the desk link.
          email: owner.email ?? 'NA',
          phone: owner.phone ?? null,
        },
        notificationUrl: `${this.apiUrl}/payments/${this.gateway.name}/webhook`,
        redirectionUrl: `${this.returnUrl}/payments/result?paymentId=${id.toString()}`,
        expiresInMinutes: this.ttlMinutes,
      });
    } catch (error) {
      if (error instanceof GatewayError)
        throw new BadGatewayException(error.message);
      throw error;
    }
    await this.payments.create({
      _id: id,
      invoice: invoice._id,
      patient: invoice.patient,
      reference,
      provider: this.gateway.name,
      amount,
      currency: invoice.currency,
      providerOrderId: session.providerOrderId,
      providerIntentionId: session.providerIntentionId,
      expiresAt,
      createdBy: new Types.ObjectId(actor.id),
      createdByRole: actor.role,
    });
    await this.audit.record(actor, {
      action: 'checkout',
      entity: 'online_payment',
      entityId: id,
      patientId: invoice.patient,
      metadata: { invoice: invoice.number, amount },
    });
    return {
      paymentId: id.toString(),
      checkoutUrl: session.checkoutUrl,
      amount,
      currency: invoice.currency,
      expiresAt,
    };
  }

  /** Where an online payment stands (the patient's own, or any for the desk). */
  async get(actor: Actor, id: string): Promise<OnlinePaymentResponse> {
    const payment = isValidObjectId(id)
      ? await this.payments.findById(id).lean<OnlinePaymentLean>()
      : null;
    if (
      !payment ||
      (actor.role === Role.Patient &&
        payment.patient.toString() !== actor.patientId)
    )
      throw new NotFoundException('Payment not found');
    return this.toResponse(payment, actor);
  }

  /** The online payment attempts of an invoice, newest first (the patient's own, or any for staff). */
  async listForInvoice(
    actor: Actor,
    invoiceId: string,
  ): Promise<OnlinePaymentResponse[]> {
    const invoice = await this.invoices.getForCheckout(actor, invoiceId);
    const rows = await this.payments
      .find({ invoice: invoice._id })
      .sort({ createdAt: -1, _id: -1 })
      .limit(50)
      .lean<OnlinePaymentLean[]>();
    return rows.map((r) => this.toResponse(r, actor));
  }

  /** Admin: online payments by status (`needs_review` for the ones to check). */
  async list(
    actor: Actor,
    query: ListOnlinePaymentsQueryDto,
  ): Promise<Paginated<OnlinePaymentResponse>> {
    const filter: FilterQuery<OnlinePayment> = {};
    if (query.status) filter.status = query.status;
    if (query.invoiceId) filter.invoice = new Types.ObjectId(query.invoiceId);
    const [rows, total] = await Promise.all([
      this.payments
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<OnlinePaymentLean[]>(),
      this.payments.countDocuments(filter),
    ]);
    return buildPage(
      rows.map((r) => this.toResponse(r, actor)),
      total,
      query.page,
      query.limit,
    );
  }

  /**
   * Admin: closes a payment that needed review, once it was dealt with (the right
   * amount recorded on the invoice, or the money refunded at the provider).
   */
  async resolve(
    actor: Actor,
    id: string,
    dto: ResolveOnlinePaymentDto,
  ): Promise<OnlinePaymentResponse> {
    const resolved = isValidObjectId(id)
      ? await this.payments
          .findOneAndUpdate(
            { _id: id, status: OnlinePaymentStatus.NeedsReview },
            {
              $set: {
                status: OnlinePaymentStatus.Resolved,
                reviewedAt: new Date(),
                reviewedBy: new Types.ObjectId(actor.id),
                reviewNote: dto.note,
              },
            },
            { new: true },
          )
          .lean<OnlinePaymentLean>()
      : null;
    if (!resolved) {
      if (isValidObjectId(id) && (await this.payments.exists({ _id: id })))
        throw new ConflictException('This payment does not need review');
      throw new NotFoundException('Payment not found');
    }
    await this.audit.record(actor, {
      action: 'update',
      entity: 'online_payment',
      entityId: resolved._id,
      patientId: resolved.patient,
      metadata: { resolved: dto.note },
    });
    return this.toResponse(resolved, actor);
  }

  /**
   * The gateway's callback. Returns false when the signature is wrong. A verified
   * callback is always acknowledged (so the gateway stops retrying), even when it
   * concerns a payment this clinic doesn't know.
   */
  async handleCallback(
    query: Record<string, unknown>,
    body: unknown,
  ): Promise<boolean> {
    const event = this.gateway.verifyCallback(query, body);
    if (!event) return false;
    const payment = await this.findFor(event);
    if (!payment) {
      this.logger.warn(
        `Payment callback for an unknown order (${event.providerOrderId ?? event.reference ?? '?'})`,
      );
      return true;
    }
    if (event.pending) return true;
    if (!event.succeeded) {
      await this.payments.updateOne(
        { _id: payment._id, status: OnlinePaymentStatus.Pending },
        {
          $set: {
            status: OnlinePaymentStatus.Failed,
            transactionId: event.transactionId,
            completedAt: new Date(),
          },
        },
      );
      return true;
    }
    if (
      event.amount !== payment.amount ||
      event.currency !== payment.currency
    ) {
      this.logger.error(
        `Payment ${payment.reference}: the gateway reports ${event.amount} ${event.currency}, expected ${payment.amount} ${payment.currency}; not recorded, marked for review`,
      );
      // Kept for an admin to check with the provider (GET /billing/online-payments?status=needs_review).
      await this.payments.updateOne(
        {
          _id: payment._id,
          status: {
            $in: [OnlinePaymentStatus.Pending, OnlinePaymentStatus.Failed],
          },
        },
        {
          $set: {
            status: OnlinePaymentStatus.NeedsReview,
            transactionId: event.transactionId,
            reportedAmount: event.amount,
            reportedCurrency: event.currency,
            completedAt: new Date(),
          },
        },
      );
      return true;
    }
    const actor: Actor = {
      id: payment.createdBy.toString(),
      role: payment.createdByRole,
      sessionId: '',
    };
    const { recorded } = await this.invoices.recordGatewayPayment({
      invoiceId: payment.invoice,
      amount: event.amount,
      reference: event.transactionId,
      actor,
    });
    await this.payments.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: OnlinePaymentStatus.Succeeded,
          transactionId: event.transactionId,
          completedAt: payment.completedAt ?? new Date(),
        },
      },
    );
    if (recorded)
      await this.audit.record(actor, {
        action: 'payment',
        entity: 'online_payment',
        entityId: payment._id,
        patientId: payment.patient,
        metadata: {
          amount: event.amount,
          transactionId: event.transactionId,
          via: this.gateway.name,
        },
      });
    return true;
  }

  private async findFor(
    event: TransactionEvent,
  ): Promise<OnlinePaymentLean | null> {
    if (event.providerOrderId) {
      const byOrder = await this.payments
        .findOne({
          provider: this.gateway.name,
          providerOrderId: event.providerOrderId,
        })
        .lean<OnlinePaymentLean>();
      if (byOrder) return byOrder;
    }
    return event.reference
      ? this.payments
          .findOne({ reference: event.reference })
          .lean<OnlinePaymentLean>()
      : null;
  }

  private toResponse(
    p: OnlinePaymentLean,
    viewer: Actor,
  ): OnlinePaymentResponse {
    const expired =
      p.status === OnlinePaymentStatus.Pending && p.expiresAt < new Date();
    const staff = viewer.role !== Role.Patient;
    return {
      id: p._id.toString(),
      invoiceId: p.invoice.toString(),
      amount: p.amount,
      currency: p.currency,
      status: expired ? 'expired' : p.status,
      provider: p.provider,
      transactionId: p.transactionId ?? null,
      createdAt: p.createdAt,
      completedAt: p.completedAt ?? null,
      expiresAt: p.expiresAt,
      reportedAmount: staff ? (p.reportedAmount ?? null) : null,
      reportedCurrency: staff ? (p.reportedCurrency ?? null) : null,
      reviewNote: staff ? (p.reviewNote ?? null) : null,
      reviewedAt: staff ? (p.reviewedAt ?? null) : null,
    };
  }
}
