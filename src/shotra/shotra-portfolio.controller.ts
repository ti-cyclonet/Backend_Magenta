import { Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { ShotraPortfolioService } from './shotra-portfolio.service';

@ApiTags('work-orders')
@ApiBearerAuth()
@Controller('work-orders')
export class ShotraPortfolioController {
  constructor(
    private readonly portfolio: ShotraPortfolioService,
    private readonly technicians: TechniciansService,
  ) {}

  /** Lleva una foto de la OT terminada al portafolio del técnico en Shotra. */
  @Post(':id/evidence/:evidenceId/shotra-portfolio')
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string,
  ) {
    return this.portfolio.add(await this.technicians.idFor(user), id, evidenceId);
  }
}
