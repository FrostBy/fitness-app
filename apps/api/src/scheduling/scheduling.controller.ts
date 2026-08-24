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
  availabilityImpactSchema,
  createBookingSchema,
  createGymSchema,
  reassignGymSchema,
  dateRangeQuerySchema,
  participantStatusSchema,
  resolveCancelSchema,
  updateAvailabilitySchema,
  updateBookingSchema,
  updateWorkHoursSchema,
  weekStartBodySchema,
  type AvailabilityImpactPayload,
  type CreateBookingPayload,
  type CreateGymPayload,
  type ReassignGymPayload,
  type DateRangeQuery,
  type ParticipantStatusPayload,
  type ResolveCancelPayload,
  type UpdateAvailabilityPayload,
  type UpdateBookingPayload,
  type UpdateWorkHoursPayload,
  type WeekStartBody,
} from '@fitness/shared';
import { AuthGuard, TrainerGuard, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SchedulingService } from './scheduling.service';

const isoDateParamSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const weekStartQuerySchema = z.object({
  weekStart: isoDateParamSchema,
});
type WeekStartQuery = z.infer<typeof weekStartQuerySchema>;

const suggestionsQuerySchema = z.object({
  clientIds: z.string().min(1),
  durationMin: z.coerce.number().int().min(30).max(240),
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
});
type SuggestionsQuery = z.infer<typeof suggestionsQuerySchema>;

@Controller('workspace')
@UseGuards(AuthGuard, TrainerGuard)
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get('gyms')
  listGyms(@CurrentUser() trainer: SessionUser) {
    return this.scheduling.listGyms(trainer.id);
  }

  @Post('gyms')
  createGym(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(createGymSchema)) payload: CreateGymPayload,
  ) {
    return this.scheduling.createGym(trainer.id, payload);
  }

  @Post('gyms/:gymId/reassign')
  @HttpCode(204)
  async reassignGym(
    @CurrentUser() trainer: SessionUser,
    @Param('gymId') gymId: string,
    @Body(new ZodValidationPipe(reassignGymSchema)) payload: ReassignGymPayload,
  ) {
    await this.scheduling.reassignGym(trainer.id, gymId, payload.targetGymId);
  }

  @Delete('gyms/:gymId')
  @HttpCode(204)
  async deleteGym(@CurrentUser() trainer: SessionUser, @Param('gymId') gymId: string) {
    await this.scheduling.deleteGym(trainer.id, gymId);
  }

  @Get('work-hours')
  getWorkHours(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(weekStartQuerySchema)) query: WeekStartQuery,
  ) {
    return this.scheduling.getWorkHours(trainer.id, query.weekStart);
  }

  @Put('work-hours')
  @HttpCode(204)
  async updateWorkHours(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(updateWorkHoursSchema)) payload: UpdateWorkHoursPayload,
  ) {
    await this.scheduling.updateWorkHours(trainer.id, payload);
  }

  @Delete('work-hours/override/:weekStart')
  @HttpCode(204)
  async resetWeekOverride(
    @CurrentUser() trainer: SessionUser,
    @Param('weekStart', new ZodValidationPipe(isoDateParamSchema)) weekStart: string,
  ) {
    await this.scheduling.resetWeekOverride(trainer.id, weekStart);
  }

  @Get('calendar')
  calendar(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(dateRangeQuerySchema)) range: DateRangeQuery,
  ) {
    return this.scheduling.listCalendar(trainer.id, new Date(range.from), new Date(range.to));
  }

  @Get('drafts/summary')
  draftSummary(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(dateRangeQuerySchema)) range: DateRangeQuery,
  ) {
    return this.scheduling.getDraftSummary(trainer.id, new Date(range.from), new Date(range.to));
  }

  @Get('drafts/preview')
  draftPreview(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(dateRangeQuerySchema)) range: DateRangeQuery,
  ) {
    return this.scheduling.previewDrafts(trainer.id, new Date(range.from), new Date(range.to));
  }

  @Get('out-of-work')
  outOfWork(@CurrentUser() trainer: SessionUser) {
    return this.scheduling.listOutOfWork(trainer.id);
  }

  @Post('plan-week')
  planWeek(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(weekStartBodySchema)) body: WeekStartBody,
  ) {
    return this.scheduling.planWeek(trainer.id, body.weekStart);
  }

  @Post('drafts/confirm')
  @HttpCode(204)
  async confirmDrafts(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(weekStartBodySchema)) body: WeekStartBody,
  ) {
    await this.scheduling.confirmDrafts(trainer.id, body.weekStart);
  }

  @Post('drafts/reset')
  @HttpCode(204)
  async resetDrafts(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(weekStartBodySchema)) body: WeekStartBody,
  ) {
    await this.scheduling.resetDrafts(trainer.id, body.weekStart);
  }

  @Get('clients/:clientId/availability')
  clientAvailability(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
  ) {
    return this.scheduling.getClientAvailabilitySlots(trainer.id, clientId);
  }

  @Get('clients/:clientId/busy')
  clientBusy(
    @CurrentUser() trainer: SessionUser,
    @Param('clientId') clientId: string,
    @Query(new ZodValidationPipe(dateRangeQuerySchema)) range: DateRangeQuery,
  ) {
    return this.scheduling.getClientBusy(trainer.id, clientId, new Date(range.from), new Date(range.to));
  }

  @Get('suggestions')
  suggestions(
    @CurrentUser() trainer: SessionUser,
    @Query(new ZodValidationPipe(suggestionsQuerySchema)) query: SuggestionsQuery,
  ) {
    return this.scheduling.getSuggestions(
      trainer.id,
      query.clientIds.split(',').filter(Boolean),
      query.durationMin,
      new Date(query.from),
      new Date(query.to),
    );
  }

  @Get('cancel-requests')
  cancelRequests(@CurrentUser() trainer: SessionUser) {
    return this.scheduling.listCancelRequests(trainer.id);
  }

  @Post('cancel-requests/:requestId/resolve')
  resolveCancel(
    @CurrentUser() trainer: SessionUser,
    @Param('requestId') requestId: string,
    @Body(new ZodValidationPipe(resolveCancelSchema)) payload: ResolveCancelPayload,
  ) {
    return this.scheduling.resolveCancelRequest(trainer.id, requestId, payload.action);
  }

  @Patch('bookings/:bookingId/participants/:clientId')
  @HttpCode(204)
  async setParticipantStatus(
    @CurrentUser() trainer: SessionUser,
    @Param('bookingId') bookingId: string,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(participantStatusSchema)) payload: ParticipantStatusPayload,
  ) {
    await this.scheduling.setParticipantStatus(trainer.id, bookingId, clientId, payload.status);
  }

  @Post('bookings')
  createBooking(
    @CurrentUser() trainer: SessionUser,
    @Body(new ZodValidationPipe(createBookingSchema)) payload: CreateBookingPayload,
  ) {
    return this.scheduling.createBooking(trainer.id, payload);
  }

  @Patch('bookings/:bookingId')
  @HttpCode(204)
  async updateBooking(
    @CurrentUser() trainer: SessionUser,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(updateBookingSchema)) payload: UpdateBookingPayload,
  ) {
    await this.scheduling.updateBooking(trainer.id, bookingId, payload);
  }

  @Delete('bookings/:bookingId')
  @HttpCode(204)
  async deleteBooking(@CurrentUser() trainer: SessionUser, @Param('bookingId') bookingId: string) {
    await this.scheduling.deleteBooking(trainer.id, bookingId);
  }
}

@Controller('me')
@UseGuards(AuthGuard)
export class MeSchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get('availability')
  getAvailability(
    @CurrentUser() currentUser: SessionUser,
    @Query(new ZodValidationPipe(weekStartQuerySchema)) query: WeekStartQuery,
  ) {
    return this.scheduling.getAvailabilityWeek(currentUser.id, query.weekStart);
  }

  @Put('availability')
  @HttpCode(204)
  async updateAvailability(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(updateAvailabilitySchema)) payload: UpdateAvailabilityPayload,
  ) {
    await this.scheduling.updateAvailability(currentUser.id, payload);
  }

  @Post('availability/impact')
  availabilityImpact(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(availabilityImpactSchema)) payload: AvailabilityImpactPayload,
  ) {
    return this.scheduling.getAvailabilityImpact(currentUser.id, payload);
  }

  @Delete('availability/override/:weekStart')
  @HttpCode(204)
  async resetAvailabilityWeek(
    @CurrentUser() currentUser: SessionUser,
    @Param('weekStart', new ZodValidationPipe(isoDateParamSchema)) weekStart: string,
  ) {
    await this.scheduling.resetAvailabilityWeek(currentUser.id, weekStart);
  }

  @Get('bookings')
  bookings(
    @CurrentUser() currentUser: SessionUser,
    @Query(new ZodValidationPipe(dateRangeQuerySchema)) range: DateRangeQuery,
  ) {
    return this.scheduling.listClientBookings(
      currentUser.id,
      new Date(range.from),
      new Date(range.to),
    );
  }

  @Post('bookings/:bookingId/cancel')
  cancelBooking(@CurrentUser() currentUser: SessionUser, @Param('bookingId') bookingId: string) {
    return this.scheduling.requestCancel(currentUser.id, bookingId);
  }

  @Get('events')
  events(@CurrentUser() currentUser: SessionUser) {
    return this.scheduling.listEvents(currentUser.id);
  }

  @Post('events/read')
  @HttpCode(204)
  async markRead(@CurrentUser() currentUser: SessionUser) {
    await this.scheduling.markEventsRead(currentUser.id);
  }
}
