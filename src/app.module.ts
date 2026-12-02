import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { MagentaAccessGuard } from './auth/guards/magenta-access.guard';
import { HealthModule } from './health/health.module';
import { CommissionsModule } from './commissions/commissions.module';

@Module({
  imports: [ScheduleModule.forRoot(), PrismaModule, AuthModule, HealthModule, CommissionsModule],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: MagentaAccessGuard },
  ],
})
export class AppModule {}
