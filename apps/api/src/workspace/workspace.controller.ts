import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  approveClientSchema,
  createInviteSchema,
  createNoteSchema,
  updateClientSchema,
  updateNoteSchema,
  updateTrainerSettingsSchema,
  type ApproveClientPayload,
  type CreateInvitePayload,
  type CreateNotePayload,
  type UpdateClientPayload,
  type UpdateNotePayload,
  type UpdateTrainerSettingsPayload,
} from '@fitness/shared';
import { AuthGuard, TrainerGuard, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WorkspaceService } from './workspace.service';

@Controller('workspace')
@UseGuards(AuthGuard, TrainerGuard)
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('settings')
  getSettings(@CurrentUser() trainer: SessionUser) {
    return this.workspace.getSettings(trainer.id);
  }

  @Patch('settings')
  updateSettings(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(updateTrainerSettingsSchema)) payload: UpdateTrainerSettingsPayload,
  ) {
    return this.workspace.updateSettings(trainer.id, payload);
  }

  @Post('invites')
  createInvite(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(createInviteSchema)) payload: CreateInvitePayload,
  ) {
    return this.workspace.createInvite(trainer.id, payload.contactEmail);
  }

  @Get('invites')
  listInvites(@CurrentUser() trainer: SessionUser) {
    return this.workspace.listInvites(trainer.id);
  }

  @Delete('invites/:id')
  @HttpCode(204)
  async revokeInvite(@CurrentUser() trainer: SessionUser, @Param('id') id: string) {
    await this.workspace.revokeInvite(trainer.id, id);
  }

  @Get('clients')
  listClients(@CurrentUser() trainer: SessionUser) {
    return this.workspace.listClients(trainer.id);
  }

  @Get('clients/:clientId')
  getClientDetail(@CurrentUser() trainer: SessionUser, @Param('clientId') clientId: string) {
    return this.workspace.getClientDetail(trainer.id, clientId);
  }

  @Post('clients/:clientId/approve')
  @HttpCode(204)
  async approveClient(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(approveClientSchema)) payload: ApproveClientPayload,
  ) {
    await this.workspace.approveClient(trainer.id, clientId, payload);
  }

  @Patch('clients/:clientId')
  @HttpCode(204)
  async updateClient(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(updateClientSchema)) payload: UpdateClientPayload,
  ) {
    await this.workspace.updateClient(trainer.id, clientId, payload);
  }

  @Delete('clients/:clientId')
  @HttpCode(204)
  async kickClient(@CurrentUser() trainer: SessionUser, @Param('clientId') clientId: string) {
    await this.workspace.kickClient(trainer.id, clientId);
  }


  @Post('clients/:clientId/notes')
  createNote(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(createNoteSchema)) payload: CreateNotePayload,
  ) {
    return this.workspace.createNote(trainer.id, clientId, payload);
  }

  @Patch('notes/:noteId')
  updateNote(
    @CurrentUser() trainer: SessionUser,
    @Param('noteId') noteId: string,
    @Body(new ZodValidationPipe(updateNoteSchema)) payload: UpdateNotePayload,
  ) {
    return this.workspace.updateNote(trainer.id, noteId, payload);
  }

  @Delete('notes/:noteId')
  @HttpCode(204)
  async deleteNote(@CurrentUser() trainer: SessionUser, @Param('noteId') noteId: string) {
    await this.workspace.deleteNote(trainer.id, noteId);
  }
}
