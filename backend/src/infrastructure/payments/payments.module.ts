import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { DisabledPaymentGateway, PaymentGateway } from './payment-gateway';
import { PaymobGateway } from './paymob.gateway';

/** The configured online payment provider (PAYMENT_PROVIDER). */
@Module({
  providers: [
    {
      provide: PaymentGateway,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PaymentGateway =>
        config.get('PAYMENT_PROVIDER', { infer: true }) === 'paymob'
          ? new PaymobGateway({
              apiUrl: config.get('PAYMOB_API_URL', { infer: true }),
              secretKey: config.get('PAYMOB_SECRET_KEY', { infer: true }),
              publicKey: config.get('PAYMOB_PUBLIC_KEY', { infer: true }),
              hmacSecret: config.get('PAYMOB_HMAC_SECRET', { infer: true }),
              integrationIds: config
                .get('PAYMOB_INTEGRATION_IDS', { infer: true })
                .split(',')
                .filter(Boolean)
                .map(Number),
            })
          : new DisabledPaymentGateway(),
    },
  ],
  exports: [PaymentGateway],
})
export class PaymentsInfraModule {}
