import { Module } from '@nestjs/common';
import { TechnicianPayController } from './technician-pay.controller';
import { TechnicianPayService } from './technician-pay.service';

@Module({
  controllers: [TechnicianPayController],
  providers: [TechnicianPayService],
})
export class TechnicianPayModule {}
