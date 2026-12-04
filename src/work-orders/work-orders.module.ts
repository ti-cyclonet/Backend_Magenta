import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { EquipmentModule } from '../equipment/equipment.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';

@Module({
  imports: [ClientsModule, EquipmentModule, CommissionsModule],
  controllers: [WorkOrdersController],
  providers: [WorkOrdersService],
})
export class WorkOrdersModule {}
