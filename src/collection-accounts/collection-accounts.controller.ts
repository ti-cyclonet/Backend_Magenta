import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { IssueCollectionAccountDto, IssuerDto, ListCollectionAccountsQuery, MarkPaidDto, VoidDto } from './collection-account.dto';
import { CollectionAccountsService } from './collection-accounts.service';

@ApiTags('collection-accounts')
@ApiBearerAuth()
@Controller()
export class CollectionAccountsController {
  constructor(
    private readonly accounts: CollectionAccountsService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get('collection-accounts')
  async list(@CurrentUser() user: AuthUser, @Query() query: ListCollectionAccountsQuery) {
    return this.accounts.list(await this.technicians.idFor(user), query);
  }

  /** Datos del técnico que van en sus cuentas de cobro. */
  @Get('collection-accounts/issuer')
  async issuer(@CurrentUser() user: AuthUser) {
    return this.accounts.issuer(await this.technicians.idFor(user));
  }

  @Put('collection-accounts/issuer')
  async saveIssuer(@CurrentUser() user: AuthUser, @Body() dto: IssuerDto) {
    return this.accounts.saveIssuer(await this.technicians.idFor(user), dto);
  }

  @Post('work-orders/:id/collection-account')
  async issue(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: IssueCollectionAccountDto) {
    return this.accounts.issue(await this.technicians.idFor(user), id, dto);
  }

  @Post('collection-accounts/:id/link')
  async link(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.link(await this.technicians.idFor(user), id);
  }

  @Post('collection-accounts/:id/paid')
  async paid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkPaidDto) {
    return this.accounts.markPaid(await this.technicians.idFor(user), id, dto.paid);
  }

  @Post('collection-accounts/:id/void')
  async void(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto) {
    return this.accounts.void(await this.technicians.idFor(user), id, dto.reason);
  }
}

/** La cuenta de cobro para el cliente: pública, el token es la llave. */
@ApiTags('public')
@Public()
@Controller('public/collection-accounts')
export class PublicCollectionAccountsController {
  constructor(private readonly accounts: CollectionAccountsService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.accounts.view(token);
  }
}
