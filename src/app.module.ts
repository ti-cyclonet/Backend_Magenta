import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { MagentaAccessGuard } from './auth/guards/magenta-access.guard';
import { HealthModule } from './health/health.module';
import { CommissionsModule } from './commissions/commissions.module';
import { TechniciansModule } from './technicians/technicians.module';
import { ClientsModule } from './clients/clients.module';
import { EquipmentModule } from './equipment/equipment.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { BillingModule } from './billing/billing.module';
import { CostPresetsModule } from './cost-presets/cost-presets.module';
import { ShotraModule } from './shotra/shotra.module';
import { KotizaModule } from './kotiza/kotiza.module';
import { MaintenancePlansModule } from './maintenance-plans/maintenance-plans.module';
import { CollectionAccountsModule } from './collection-accounts/collection-accounts.module';
import { TeamModule } from './team/team.module';
import { TechnicianPayModule } from './technician-pay/technician-pay.module';
import { IndicatorsModule } from './indicators/indicators.module';
import { PartsModule } from './parts/parts.module';
import { OnlinePaymentsModule } from './online-payments/online-payments.module';
import { EcosystemMetricsModule } from './ecosystem-metrics/ecosystem-metrics.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    HealthModule,
    CommissionsModule,
    TechniciansModule,
    ClientsModule,
    EquipmentModule,
    WorkOrdersModule,
    BillingModule,
    CostPresetsModule,
    ShotraModule,
    KotizaModule,
    MaintenancePlansModule,
    IndicatorsModule,
    CollectionAccountsModule,
    TeamModule,
    TechnicianPayModule,
    PartsModule,
    OnlinePaymentsModule,
    EcosystemMetricsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: MagentaAccessGuard },
  ],
})
export class AppModule {}
