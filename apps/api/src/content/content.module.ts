import { Module } from '@nestjs/common';
import { ContentService } from './content.service';
import { ExercisesController, MeContentController, PlansController } from './content.controller';

@Module({
  providers: [ContentService],
  controllers: [ExercisesController, PlansController, MeContentController],
})
export class ContentModule {}
