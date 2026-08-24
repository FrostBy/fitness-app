import type { ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { authClient } from '@/lib/auth-client';

export function GuestOnly({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const [searchParams] = useSearchParams();

  if (isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="size-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      </div>
    );
  }

  if (session) {
    return <Navigate to={searchParams.get('redirect') ?? '/'} replace />;
  }

  return children;
}
