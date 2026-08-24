import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { validateEnv } from './config/env';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './redis/redis.module';
import { HealthModule } from './health/health.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { SchedulingModule } from './scheduling/scheduling.module';
import { ContentModule } from './content/content.module';
import { ProgressModule } from './progress/progress.module';
import { OnboardingModule } from './onboarding/onboarding.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'static'),
      serveRoot: '/static',
    }),
    DatabaseModule,
    RedisModule,
    AuthModule,
    HealthModule,
    WorkspaceModule,
    SchedulingModule,
    ContentModule,
    ProgressModule,
    OnboardingModule,
  ],
})
export class AppModule {}
