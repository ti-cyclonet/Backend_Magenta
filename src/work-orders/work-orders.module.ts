import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { EquipmentModule } from '../equipment/equipment.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';
import { EvidenceService } from './evidence.service';
import { ClientReportService } from './client-report.service';
import { PublicReportsController } from './public-reports.controller';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [ClientsModule, EquipmentModule, CommissionsModule, StorageModule],
  controllers: [WorkOrdersController, PublicReportsController],
  providers: [WorkOrdersService, EvidenceService, ClientReportService],
  exports: [WorkOrdersService, ClientReportService],
})
export class WorkOrdersModule {}
