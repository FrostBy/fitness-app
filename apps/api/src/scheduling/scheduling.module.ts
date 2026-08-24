import { Module } from '@nestjs/common';
import { SchedulingService } from './scheduling.service';
import { MeSchedulingController, SchedulingController } from './scheduling.controller';

@Module({
  providers: [SchedulingService],
  controllers: [SchedulingController, MeSchedulingController],
})
export class SchedulingModule {}
