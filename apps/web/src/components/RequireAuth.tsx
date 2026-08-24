import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { authClient } from '@/lib/auth-client';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="size-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      </div>
    );
  }

  if (!session) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  return children;
}

export function TrainerOnly({ children }: { children: ReactNode }) {
  const { data: session } = authClient.useSession();

  // Capability check, not context: a 'both' account may always open trainer routes.
  if (session && session.user.role === 'client') {
    return <Navigate to="/" replace />;
  }

  return children;
}
