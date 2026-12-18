import { Module } from '@nestjs/common';
import { EquipmentModule } from '../equipment/equipment.module';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { MaintenancePlansController } from './maintenance-plans.controller';
import { MaintenancePlansService } from './maintenance-plans.service';
import { VisitsController } from './visits.controller';

@Module({
  imports: [EquipmentModule, WorkOrdersModule],
  controllers: [MaintenancePlansController, VisitsController],
  providers: [MaintenancePlansService],
})
export class MaintenancePlansModule {}
