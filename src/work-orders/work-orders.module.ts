import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { EquipmentModule } from '../equipment/equipment.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';
import { EvidenceService } from './evidence.service';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [ClientsModule, EquipmentModule, CommissionsModule, StorageModule],
  controllers: [WorkOrdersController],
  providers: [WorkOrdersService, EvidenceService],
})
export class WorkOrdersModule {}
