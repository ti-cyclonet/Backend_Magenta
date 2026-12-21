import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { CreateInvitationDto, JoinDto, TeamDto } from './team.dto';
import { TeamService } from './team.service';

@ApiTags('team')
@ApiBearerAuth()
@Controller('team')
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    return this.team.get(await this.technicians.idFor(user));
  }

  /** Activa el equipo de trabajo (la cuenta pasa a ser empresa) o cambia el nombre. */
  @Put()
  async save(@CurrentUser() user: AuthUser, @Body() dto: TeamDto) {
    return this.team.save(await this.technicians.idFor(user), dto.name);
  }

  @Delete()
  async close(@CurrentUser() user: AuthUser) {
    return this.team.close(await this.technicians.idFor(user));
  }

  @Post('invitations')
  async invite(@CurrentUser() user: AuthUser, @Body() dto: CreateInvitationDto) {
    return this.team.invite(await this.technicians.idFor(user), dto);
  }

  @Delete('invitations/:id')
  async revoke(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.revokeInvitation(await this.technicians.idFor(user), id);
  }

  /** El técnico acepta la invitación con su cuenta. */
  @Post('join')
  async join(@CurrentUser() user: AuthUser, @Body() dto: JoinDto) {
    return this.team.join(await this.technicians.idFor(user), dto.token);
  }

  /** El técnico se retira de la empresa. */
  @Post('leave')
  async leave(@CurrentUser() user: AuthUser) {
    return this.team.leave(await this.technicians.idFor(user));
  }

  /** La empresa retira a un técnico. */
  @Delete('members/:technicianId')
  async remove(@CurrentUser() user: AuthUser, @Param('technicianId', ParseUUIDPipe) technicianId: string) {
    return this.team.remove(await this.technicians.idFor(user), technicianId);
  }
}

@ApiTags('public')
@Public()
@Controller('public/team-invitations')
export class PublicInvitationsController {
  constructor(private readonly team: TeamService) {}

  @Get(':token')
  preview(@Param('token') token: string) {
    return this.team.preview(token);
  }
}
