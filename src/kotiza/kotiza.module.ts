import { Module } from '@nestjs/common';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { KotizaBridgeService } from './kotiza-bridge.service';
import { KotizaController } from './kotiza.controller';

@Module({ imports: [WorkOrdersModule], controllers: [KotizaController], providers: [KotizaBridgeService] })
export class KotizaModule {}
