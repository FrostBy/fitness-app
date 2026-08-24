import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH } from './auth.module';
import type { Auth } from './auth';

export type SessionUser = Auth['$Infer']['Session']['user'];

export interface AuthedRequest extends Request {
  user: SessionUser;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session) {
      throw new UnauthorizedException();
    }
    request.user = session.user;
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (session) {
      request.user = session.user;
    }
    return true;
  }
}

/** True for accounts with the trainer capability ('trainer' or 'both'). */
export function isTrainerRole(role: string | null | undefined): boolean {
  return role === 'trainer' || role === 'both';
}

@Injectable()
export class TrainerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (!isTrainerRole(request.user?.role)) {
      throw new ForbiddenException('TRAINER_ROLE_REQUIRED');
    }
    return true;
  }
}
