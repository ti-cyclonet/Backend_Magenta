import { Module } from '@nestjs/common';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { InternalController } from './internal.controller';
import { ShotraBridgeService } from './shotra-bridge.service';
import { ShotraClient } from './shotra.client';

@Module({
  imports: [WorkOrdersModule],
  controllers: [InternalController],
  providers: [ShotraBridgeService, ShotraClient],
  exports: [ShotraBridgeService],
})
export class ShotraModule {}
