import { Module } from '@nestjs/common';
import { ProgressService } from './progress.service';
import { MeProgressController, TrainerProgressController } from './progress.controller';

@Module({
  providers: [ProgressService],
  controllers: [MeProgressController, TrainerProgressController],
})
export class ProgressModule {}
