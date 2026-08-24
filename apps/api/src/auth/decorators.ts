import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthedRequest, SessionUser } from './auth.guard';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionUser => {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    return request.user;
  },
);
