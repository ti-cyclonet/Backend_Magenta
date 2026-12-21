import { Module } from '@nestjs/common';
import { PublicInvitationsController, TeamController } from './team.controller';
import { TeamService } from './team.service';

@Module({
  controllers: [TeamController, PublicInvitationsController],
  providers: [TeamService],
})
export class TeamModule {}
