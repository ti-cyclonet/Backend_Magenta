import { Module } from '@nestjs/common';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { InternalController } from './internal.controller';
import { ShotraBridgeService } from './shotra-bridge.service';
import { ShotraClient } from './shotra.client';
import { ShotraPortfolioController } from './shotra-portfolio.controller';
import { ShotraPortfolioService } from './shotra-portfolio.service';

@Module({
  imports: [WorkOrdersModule],
  controllers: [InternalController, ShotraPortfolioController],
  providers: [ShotraBridgeService, ShotraClient, ShotraPortfolioService],
  exports: [ShotraBridgeService],
})
export class ShotraModule {}
