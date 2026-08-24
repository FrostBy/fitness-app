import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import {
  adaptationSchema,
  addPlanItemSchema,
  createExerciseSchema,
  groupCommentSchema,
  reorderPlanSchema,
  setFactSchema,
  updateExerciseSchema,
  updatePlanItemSchema,
  type AdaptationPayload,
  type AddPlanItemPayload,
  type CreateExercisePayload,
  type GroupCommentPayload,
  type ReorderPlanPayload,
  type SetFactPayload,
  type UpdateExercisePayload,
  type UpdatePlanItemPayload,
} from '@fitness/shared';
import { AuthGuard, TrainerGuard, isTrainerRole, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ContentService } from './content.service';

const libraryQuerySchema = z.object({
  q: z.string().optional(),
  bodyPart: z.string().optional(),
  equipment: z.string().optional(),
  /** Only what this trainer authored — their own moves, not the global library. */
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  offset: z.coerce.number().int().min(0).default(0),
});
type LibraryQuery = z.infer<typeof libraryQuerySchema>;

const progressQuerySchema = z.object({
  clientId: z.string().min(1),
  exerciseId: z.string().min(1),
});
type ProgressQuery = z.infer<typeof progressQuerySchema>;

@Controller('exercises')
@UseGuards(AuthGuard, TrainerGuard)
export class ExercisesController {
  constructor(private readonly content: ContentService) {}

  @Get()
  list(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(libraryQuerySchema)) query: LibraryQuery,
    @Query('lang') lang = 'ru',
  ) {
    return this.content.listExercises(trainer.id, query, lang);
  }

  @Get('facets')
  facets() {
    return this.content.getFacets();
  }

  @Get('progress')
  progress(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(progressQuerySchema)) query: ProgressQuery,
  ) {
    return this.content.getExerciseProgress(trainer.id, query.clientId, query.exerciseId);
  }

  @Get(':id')
  getOne(@CurrentUser() trainer: SessionUser, @Param('id') id: string, @Query('lang') lang = 'ru') {
    return this.content.getExercise(trainer.id, id, lang);
  }

  @Post()
  create(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(createExerciseSchema)) payload: CreateExercisePayload,
    @Query('lang') lang = 'ru',
  ) {
    return this.content.createExercise(trainer.id, payload, lang);
  }

  @Patch(':id')
  update(
    @CurrentUser() trainer: SessionUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateExerciseSchema)) payload: UpdateExercisePayload,
    @Query('lang') lang = 'ru',
  ) {
    return this.content.updateExercise(trainer.id, id, payload, lang);
  }
}

@Controller('plans')
@UseGuards(AuthGuard)
export class PlansController {
  constructor(private readonly content: ContentService) {}

  @Get(':bookingId')
  getPlan(
    @CurrentUser() currentUser: SessionUser,
    @Param('bookingId') bookingId: string,
    @Query('lang') lang = 'ru',
  ) {
    return this.content.getPlan(currentUser.id, bookingId, isTrainerRole(currentUser.role), lang);
  }

  @Post(':bookingId/items')
  @HttpCode(204)
  async addItem(
    @CurrentUser() trainer: SessionUser,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(addPlanItemSchema)) payload: AddPlanItemPayload,
  ) {
    await this.content.addPlanItem(trainer.id, bookingId, payload);
  }

  @Put(':bookingId/reorder')
  @HttpCode(204)
  async reorder(
    @CurrentUser() trainer: SessionUser,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(reorderPlanSchema)) payload: ReorderPlanPayload,
  ) {
    await this.content.reorderPlan(trainer.id, bookingId, payload);
  }

  @Patch(':bookingId/group-comment')
  @HttpCode(204)
  async groupComment(
    @CurrentUser() trainer: SessionUser,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(groupCommentSchema)) payload: GroupCommentPayload,
  ) {
    await this.content.setGroupComment(trainer.id, bookingId, payload);
  }

  @Patch('items/:itemId')
  @HttpCode(204)
  async updateItem(
    @CurrentUser() trainer: SessionUser,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(updatePlanItemSchema)) payload: UpdatePlanItemPayload,
  ) {
    await this.content.updatePlanItem(trainer.id, itemId, payload);
  }

  @Delete('items/:itemId')
  @HttpCode(204)
  async deleteItem(@CurrentUser() trainer: SessionUser, @Param('itemId') itemId: string) {
    await this.content.deletePlanItem(trainer.id, itemId);
  }

  @Put('items/:itemId/adaptation')
  @HttpCode(204)
  async setAdaptation(
    @CurrentUser() trainer: SessionUser,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(adaptationSchema)) payload: AdaptationPayload,
  ) {
    await this.content.setAdaptation(trainer.id, itemId, payload);
  }

  @Delete('items/:itemId/adaptation/:clientId')
  @HttpCode(204)
  async resetAdaptation(
    @CurrentUser() trainer: SessionUser,
    @Param('itemId') itemId: string,
    @Param('clientId') clientId: string,
  ) {
    await this.content.resetAdaptation(trainer.id, itemId, clientId);
  }

  @Post('items/:itemId/facts')
  @UseGuards(TrainerGuard)
  @HttpCode(204)
  async recordFact(
    @CurrentUser() trainer: SessionUser,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(setFactSchema)) payload: SetFactPayload,
  ) {
    await this.content.recordFact(trainer.id, itemId, payload);
  }
}

const meProgressQuerySchema = z.object({
  exerciseId: z.string().min(1),
});
type MeProgressQuery = z.infer<typeof meProgressQuerySchema>;

/** Client-facing: own per-exercise progress across all trainers. */
@Controller('me')
@UseGuards(AuthGuard)
export class MeContentController {
  constructor(private readonly content: ContentService) {}

  @Get('exercise-progress')
  progress(
    @CurrentUser() currentUser: SessionUser,
    @Query(new ZodValidationPipe(meProgressQuerySchema)) query: MeProgressQuery,
  ) {
    return this.content.getExerciseProgressForClient(currentUser.id, query.exerciseId);
  }
}
