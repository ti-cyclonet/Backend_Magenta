import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { ClientReportService } from './client-report.service';
import { RatingDto } from './dto/work-order.dto';

/**
 * Informe de la OT para el cliente del técnico: público, por enlace (el token
 * es la llave). Sin el valor cobrado ni los costos.
 */
@ApiTags('public')
@Public()
@Controller('public/reports')
export class PublicReportsController {
  constructor(private readonly reports: ClientReportService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.reports.view(token);
  }

  @Post(':token/rating')
  rate(@Param('token') token: string, @Body() dto: RatingDto) {
    return this.reports.rate(token, dto);
  }
}
