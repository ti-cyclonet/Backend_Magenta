import { Module } from '@nestjs/common';
import { CommissionsModule } from '../commissions/commissions.module';
import { MercadoPagoClient } from './mercadopago.client';
import { OnlineChargesService } from './online-charges.service';
import { MercadoPagoCallbacksController, OnlinePaymentsController } from './online-payments.controller';
import { PaymentAccountsService } from './payment-accounts.service';

@Module({
  imports: [CommissionsModule],
  controllers: [OnlinePaymentsController, MercadoPagoCallbacksController],
  providers: [PaymentAccountsService, OnlineChargesService, MercadoPagoClient],
})
export class OnlinePaymentsModule {}
