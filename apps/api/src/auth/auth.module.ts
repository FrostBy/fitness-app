import { Global, Module } from '@nestjs/common';
import { envSchema } from '../config/env';
import { DRIZZLE, type Database } from '../database/database.module';
import { createAuth } from './auth';

export const AUTH = Symbol('AUTH');

@Global()
@Module({
  providers: [
    {
      provide: AUTH,
      useFactory: (db: Database) => createAuth(db, envSchema.parse(process.env)),
      inject: [DRIZZLE],
    },
  ],
  exports: [AUTH],
})
export class AuthModule {}
