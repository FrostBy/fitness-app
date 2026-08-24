import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { createMeasurementSchema, type CreateMeasurementPayload } from '@fitness/shared';
import { AuthGuard, TrainerGuard, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProgressService } from './progress.service';

/** Client-facing: own progress + own body measurements. */
@Controller('me')
@UseGuards(AuthGuard)
export class MeProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('progress')
  getProgress(@CurrentUser() user: SessionUser) {
    return this.progress.getProgress(user.id);
  }

  @Post('measurements')
  addMeasurement(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(createMeasurementSchema)) payload: CreateMeasurementPayload,
  ) {
    return this.progress.addMeasurement(user.id, user.id, payload);
  }

  @Delete('measurements/:id')
  @HttpCode(204)
  async deleteMeasurement(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    await this.progress.deleteMeasurement(user.id, id);
  }
}

/** Trainer-facing: a client's progress + entering measurements on their behalf. */
@Controller('workspace')
@UseGuards(AuthGuard, TrainerGuard)
export class TrainerProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('clients/:clientId/progress')
  getProgress(@CurrentUser() trainer: SessionUser, @Param('clientId') clientId: string) {
    return this.progress.getProgressForTrainer(trainer.id, clientId);
  }

  @Post('clients/:clientId/measurements')
  addMeasurement(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(createMeasurementSchema)) payload: CreateMeasurementPayload,
  ) {
    return this.progress.addMeasurementForTrainer(trainer.id, clientId, payload);
  }

  @Delete('clients/:clientId/measurements/:id')
  @HttpCode(204)
  async deleteMeasurement(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Param('id') id: string,
  ) {
    await this.progress.deleteMeasurementForTrainer(trainer.id, clientId, id);
  }
}
