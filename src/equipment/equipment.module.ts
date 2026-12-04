import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { EquipmentController, EquipmentTypesController } from './equipment.controller';
import { EquipmentService } from './equipment.service';
import { EquipmentTypesService } from './equipment-types.service';

@Module({
  imports: [ClientsModule],
  controllers: [EquipmentTypesController, EquipmentController],
  providers: [EquipmentService, EquipmentTypesService],
  exports: [EquipmentService],
})
export class EquipmentModule {}
