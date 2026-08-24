import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { ExperienceLevel, PublicInviteInfo } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { LanguageToggle } from '@/components/LanguageToggle';
import { switchActiveRole } from '@/lib/role';
import { cn } from '@/lib/utils';

const EXPERIENCE_LEVELS: ExperienceLevel[] = ['beginner', 'intermediate', 'advanced'];

export default function InvitePage() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { data: session, isPending: sessionPending, refetch: refetchSession } = authClient.useSession();

  const [goals, setGoals] = useState('');
  const [healthRestrictions, setHealthRestrictions] = useState('');
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>('beginner');

  const {
    data: invite,
    isPending,
    error,
  } = useQuery({
    queryKey: ['invite', token, session?.user.id],
    queryFn: () => api<PublicInviteInfo>(`/invites/${token}`),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () =>
      api(`/invites/${token}/accept`, {
        method: 'POST',
        body: {
          intake: {
            goals: goals.trim() || undefined,
            healthRestrictions: healthRestrictions.trim() || undefined,
            experienceLevel,
          },
        },
      }),
    onSuccess: async () => {
      toast.success(t('invite.accepted'));
      // A trainer who accepted is now 'both' — land them in the client context.
      // The cached session still says 'trainer', and without refreshing it first
      // they'd briefly land on the trainer screens instead.
      switchActiveRole('client');
      await refetchSession();
      navigate('/', { replace: true });
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiError && error.code === 'CONTACT_MISMATCH'
          ? t('invite.contactMismatch')
          : t('common.error'),
      ),
  });

  const redirect = encodeURIComponent(`/invite/${token}`);

  const renderBody = () => {
    if (isPending || sessionPending) {
      return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>;
    }
    if (error) {
      return (
        <p className="text-sm text-muted-foreground">
          {error instanceof ApiError && error.status === 404
            ? t('invite.notFound')
            : t('common.error')}
        </p>
      );
    }
    if (!invite) return null;

    if (invite.alreadyLinked) {
      return (
        <div className="flex flex-col gap-4">
          <p className="text-sm">{t('invite.alreadyLinked')}</p>
          <Button asChild>
            <Link to="/">{t('invite.goHome')}</Link>
          </Button>
        </div>
      );
    }

    if (invite.status !== 'pending') {
      const messageKey =
        invite.status === 'expired'
          ? 'invite.expired'
          : invite.status === 'revoked'
            ? 'invite.revoked'
            : 'invite.used';
      return <p className="text-sm text-muted-foreground">{t(messageKey)}</p>;
    }

    if (!session) {
      return (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{t('invite.needAuth')}</p>
          <Button asChild>
            <Link to={`/login?redirect=${redirect}`}>{t('auth.signIn')}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={`/register?redirect=${redirect}`}>{t('auth.signUp')}</Link>
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-4">
        {session.user.role === 'trainer' && (
          <p className="rounded-xl bg-tint px-3 py-2.5 text-xs font-semibold leading-relaxed text-tint-tx">
            {t('invite.trainerBecomesClient')}
          </p>
        )}
        <p className="text-sm text-muted-foreground">{t('invite.intakeIntro')}</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="goals">{t('client.goals')}</Label>
          <Textarea
            id="goals"
            rows={3}
            value={goals}
            onChange={(event) => setGoals(event.target.value)}
            placeholder={t('invite.goalsPlaceholder')}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="health">{t('client.healthRestrictions')}</Label>
          <Textarea
            id="health"
            rows={3}
            value={healthRestrictions}
            onChange={(event) => setHealthRestrictions(event.target.value)}
            placeholder={t('invite.healthPlaceholder')}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t('client.experience')}</Label>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
            {EXPERIENCE_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setExperienceLevel(level)}
                className={cn(
                  'rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                  experienceLevel === level
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground',
                )}
              >
                {t(`client.experience${level.charAt(0).toUpperCase()}${level.slice(1)}`)}
              </button>
            ))}
          </div>
        </div>
        <Button onClick={() => accept.mutate()} disabled={accept.isPending}>
          {t('invite.accept')}
        </Button>
      </div>
    );
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-10">
      <LanguageToggle compact />

      <div className="flex flex-col items-center gap-3 text-center">
        <div
          className="flex size-14 items-center justify-center rounded-2xl text-2xl font-extrabold text-white"
          style={{ background: 'linear-gradient(135deg, #59d6ea, #0f85b8)' }}
        >
          A
        </div>
        <h1 className="text-xl font-extrabold">
          {invite && invite.status === 'pending' && !invite.alreadyLinked
            ? t('invite.invitedBy', { name: invite.trainerName })
            : t('invite.title')}
        </h1>
      </div>
      <div className="rounded-2xl bg-card p-5 shadow-sm">{renderBody()}</div>
    </main>
  );
}
