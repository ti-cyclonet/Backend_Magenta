import { Module } from '@nestjs/common';
import { CommissionsModule } from '../commissions/commissions.module';
import { EquipmentModule } from '../equipment/equipment.module';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { MaintenancePlansController } from './maintenance-plans.controller';
import { MaintenancePlansService } from './maintenance-plans.service';
import { VisitsController } from './visits.controller';

@Module({
  imports: [CommissionsModule, EquipmentModule, WorkOrdersModule],
  controllers: [MaintenancePlansController, VisitsController],
  providers: [MaintenancePlansService],
})
export class MaintenancePlansModule {}
