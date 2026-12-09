import { Module } from '@nestjs/common';
import { CostPresetsController } from './cost-presets.controller';
import { CostPresetsService } from './cost-presets.service';

@Module({
  controllers: [CostPresetsController],
  providers: [CostPresetsService],
})
export class CostPresetsModule {}
