import { Module } from '@nestjs/common';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { KotizaBridgeService } from './kotiza-bridge.service';
import { KotizaClient } from './kotiza.client';
import { KotizaController } from './kotiza.controller';

@Module({ imports: [WorkOrdersModule], controllers: [KotizaController], providers: [KotizaBridgeService, KotizaClient] })
export class KotizaModule {}
