import { Module } from '@nestjs/common';
import { InoutClient } from './inout.client';
import { PartsController } from './parts.controller';
import { PartsService } from './parts.service';

@Module({ controllers: [PartsController], providers: [PartsService, InoutClient] })
export class PartsModule {}
