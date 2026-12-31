import { Module } from '@nestjs/common';
import { EcosystemMetricsController } from './ecosystem-metrics.controller';

@Module({ controllers: [EcosystemMetricsController] })
export class EcosystemMetricsModule {}
