import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import {
  acceptInviteSchema,
  updateGoalSchema,
  updateHealthSchema,
  type AcceptInvitePayload,
  type UpdateGoalPayload,
  type UpdateHealthPayload,
} from '@fitness/shared';
import { AuthGuard, OptionalAuthGuard, type AuthedRequest, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WorkspaceService } from './workspace.service';

@Controller('invites')
export class InvitesController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get(':token')
  @UseGuards(OptionalAuthGuard)
  getInviteInfo(@Param('token') token: string, @Req() request: AuthedRequest) {
    return this.workspace.getPublicInviteInfo(token, request.user?.id);
  }

  @Post(':token/accept')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  async acceptInvite(
    @Param('token') token: string,
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(acceptInviteSchema)) payload: AcceptInvitePayload,
  ) {
    await this.workspace.acceptInvite(token, currentUser.id, payload);
  }
}

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('trainers')
  listTrainers(@CurrentUser() currentUser: SessionUser) {
    return this.workspace.listTrainers(currentUser.id);
  }

  @Patch('health')
  @HttpCode(204)
  async updateHealth(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(updateHealthSchema)) payload: UpdateHealthPayload,
  ) {
    await this.workspace.updateOwnHealth(currentUser.id, payload.healthRestrictions);
  }

  @Patch('trainers/:trainerId/goal')
  @HttpCode(204)
  async updateGoal(
    @CurrentUser() currentUser: SessionUser,
    @Param('trainerId') trainerId: string,
    @Body(new ZodValidationPipe(updateGoalSchema)) payload: UpdateGoalPayload,
  ) {
    await this.workspace.updateOwnGoal(currentUser.id, trainerId, payload.goal);
  }

  @Post('trainers/:trainerId/renew')
  @HttpCode(204)
  async requestRenew(
    @CurrentUser() currentUser: SessionUser,
    @Param('trainerId') trainerId: string,
  ) {
    await this.workspace.requestRenew(currentUser.id, trainerId);
  }
}
