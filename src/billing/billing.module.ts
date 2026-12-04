import { Module } from '@nestjs/common';
import { CommissionsModule } from '../commissions/commissions.module';
import { CommissionBillingService } from './commission-billing.service';
import { StatementController } from './statement.controller';

/** Facturación de las comisiones acumuladas en el contrato de uso de Authoriza. */
@Module({
  imports: [CommissionsModule],
  controllers: [StatementController],
  providers: [CommissionBillingService],
})
export class BillingModule {}
