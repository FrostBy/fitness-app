import { useSyncExternalStore } from 'react';
import { authClient } from '@/lib/auth-client';

export type ActiveRole = 'trainer' | 'client';

const STORAGE_KEY = 'active-role';
const listeners = new Set<() => void>();

function readStored(): ActiveRole {
  return localStorage.getItem(STORAGE_KEY) === 'client' ? 'client' : 'trainer';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Switch the acting context of a 'both' account; single-role accounts ignore it. */
export function switchActiveRole(role: ActiveRole): void {
  localStorage.setItem(STORAGE_KEY, role);
  for (const listener of listeners) listener();
}

/**
 * The role the user is currently ACTING as. Single-role accounts are fixed;
 * a 'both' account follows the persisted context switch (default: trainer).
 */
export function useActiveRole(): {
  role: ActiveRole;
  isTrainer: boolean;
  isBoth: boolean;
  switchTo: (role: ActiveRole) => void;
} {
  const { data: session } = authClient.useSession();
  const stored = useSyncExternalStore(subscribe, readStored);
  const accountRole = session?.user.role;
  const role: ActiveRole =
    accountRole === 'both' ? stored : accountRole === 'trainer' ? 'trainer' : 'client';
  return {
    role,
    isTrainer: role === 'trainer',
    isBoth: accountRole === 'both',
    switchTo: switchActiveRole,
  };
}
