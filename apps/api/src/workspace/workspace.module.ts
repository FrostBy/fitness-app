import { Module } from '@nestjs/common';
import { WorkspaceService } from './workspace.service';
import { WorkspaceController } from './workspace.controller';
import { InvitesController, MeController } from './invites.controller';

@Module({
  providers: [WorkspaceService],
  controllers: [WorkspaceController, InvitesController, MeController],
})
export class WorkspaceModule {}
