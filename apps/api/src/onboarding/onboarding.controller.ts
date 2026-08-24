import { Body, Controller, Get, HttpCode, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  onboardingFlowSchema,
  onboardingStepSchema,
  type OnboardingFlowPayload,
  type OnboardingStateResponse,
  type OnboardingStepPayload,
} from '@fitness/shared';
import { AuthGuard, type SessionUser } from '../auth/auth.guard';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { OnboardingService } from './onboarding.service';

/**
 * The tour drives real endpoints; these four only track where someone is and
 * build/tear down the fake people they practise on.
 */
@Controller('onboarding')
@UseGuards(AuthGuard)
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('state')
  async getState(
    @CurrentUser() currentUser: SessionUser,
    @Query(new ZodValidationPipe(onboardingFlowSchema)) query: OnboardingFlowPayload,
  ): Promise<OnboardingStateResponse> {
    return { state: await this.onboarding.getState(currentUser.id, query.flow) };
  }

  @Post('start')
  async start(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(onboardingFlowSchema)) payload: OnboardingFlowPayload,
  ): Promise<OnboardingStateResponse> {
    return { state: await this.onboarding.start(currentUser.id, payload.flow) };
  }

  @Patch('step')
  @HttpCode(204)
  async setStep(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(onboardingStepSchema)) payload: OnboardingStepPayload,
  ) {
    await this.onboarding.setStep(currentUser.id, payload.flow, payload.step);
  }

  /** Finishing and canceling are one call — both wipe the demo world. */
  @Post('finish')
  @HttpCode(204)
  async finish(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(onboardingFlowSchema)) payload: OnboardingFlowPayload,
  ) {
    await this.onboarding.finish(currentUser.id, payload.flow);
  }

  /** «Пройти обучение заново» — the only entry point for pre-existing accounts. */
  @Post('restart')
  async restart(
    @CurrentUser() currentUser: SessionUser,
    @Body(new ZodValidationPipe(onboardingFlowSchema)) payload: OnboardingFlowPayload,
  ): Promise<OnboardingStateResponse> {
    return { state: await this.onboarding.restart(currentUser.id, payload.flow) };
  }
}
