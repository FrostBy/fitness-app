import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight, Copy, Users } from 'lucide-react';
import type { ClientListItem, InviteResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { BottomSheet } from '@/components/BottomSheet';
import { EmptyState } from '@/components/EmptyState';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

function inviteUrl(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}

function NewClientCard({ client }: { client: ClientListItem }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/clients/${client.clientId}`}
      data-tour="client-new"
      className="flex items-center gap-3 rounded-xl border border-tint-tx/40 bg-tint/40 p-3"
    >
      <InitialsAvatar name={client.name} className="size-9 text-xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{client.name}</p>
        <p className="truncate text-xs text-muted-foreground">{t('clients.newHint')}</p>
      </div>
      <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
        {t('clients.view')}
      </span>
    </Link>
  );
}

/** Active client row: name + last visit, weekly progress as "done/plan" + a mini 3-color bar. */
function ClientRow({ client }: { client: ClientListItem }) {
  const { t } = useTranslation();
  const pct =
    client.planPerWeek > 0
      ? Math.min(100, Math.round((client.doneThisWeek / client.planPerWeek) * 100))
      : 0;
  const barColor =
    client.doneThisWeek >= client.planPerWeek
      ? 'bg-ok'
      : client.doneThisWeek === 0
        ? 'bg-bad'
        : 'bg-warn';
  return (
    <Link
      to={`/clients/${client.clientId}`}
      data-tour="client-row"
      className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5"
    >
      <InitialsAvatar name={client.name} className="size-9 text-xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{client.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {client.lastVisitAt
            ? t('clients.lastVisit', { date: formatDate(client.lastVisitAt) })
            : t('clients.lastVisitNever')}
          {client.packTotal > 0
            ? ` · ${t('client.packLeftOf', { remaining: client.packRemaining, total: client.packTotal })}`
            : ''}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-xs font-extrabold tabular-nums">
          {t('clients.planProgress', { done: client.doneThisWeek, plan: client.planPerWeek })}
        </p>
        <div className="mt-1 h-1 w-10 overflow-hidden rounded-full bg-surf-2">
          <div className={cn('h-full rounded-full', barColor)} style={{ width: `${pct}%` }} />
        </div>
      </div>
    </Link>
  );
}

/** Ended (pack finished) row: name + last visit + a quick "Продлить" that reactivates the client. */
function EndedRow({
  client,
  onRenew,
  pending,
}: {
  client: ClientListItem;
  onRenew: (clientId: string) => void;
  pending: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 opacity-85">
      <Link to={`/clients/${client.clientId}`} className="flex min-w-0 flex-1 items-center gap-3">
        <InitialsAvatar name={client.name} className="size-9 text-xs" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{client.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {client.lastVisitAt
              ? t('clients.lastVisit', { date: formatDate(client.lastVisitAt) })
              : t('clients.lastVisitNever')}
            {client.packTotal > 0
              ? ` · ${t('client.packLeftOf', { remaining: client.packRemaining, total: client.packTotal })}`
              : ''}
          </p>
        </div>
      </Link>
      <Button
        size="sm"
        className="shrink-0 rounded-full font-bold"
        disabled={pending}
        onClick={() => onRenew(client.clientId)}
      >
        {t('client.renew')}
      </Button>
    </div>
  );
}

export default function ClientsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [inviteDetail, setInviteDetail] = useState<InviteResponse | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [contactEmail, setContactEmail] = useState('');

  const { data: clients, isPending } = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientListItem[]>('/workspace/clients'),
  });
  const { data: invites } = useQuery({
    queryKey: ['invites'],
    queryFn: () => api<InviteResponse[]>('/workspace/invites'),
  });

  const createInvite = useMutation({
    mutationFn: () =>
      api<InviteResponse>('/workspace/invites', {
        method: 'POST',
        body: contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {},
      }),
    onSuccess: (invite) => {
      void queryClient.invalidateQueries({ queryKey: ['invites'] });
      setCreateOpen(false);
      setContactEmail('');
      setInviteDetail(invite);
    },
    onError: () => toast.error(t('common.error')),
  });

  const revokeInvite = useMutation({
    mutationFn: (id: string) => api(`/workspace/invites/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invites'] });
      setInviteDetail(null);
    },
    onError: () => toast.error(t('common.error')),
  });

  const renew = useMutation({
    mutationFn: (clientId: string) =>
      // Quick renew = a fresh 10-session pack; trainer fine-tunes the size in the profile.
      api(`/workspace/clients/${clientId}`, {
        method: 'PATCH',
        body: { packTotal: 10 },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success(t('common.saved'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const copyLink = async (token: string) => {
    await navigator.clipboard.writeText(inviteUrl(token));
    toast.success(t('common.copied'));
  };

  const newClients = (clients ?? []).filter((client) => client.status === 'new');
  const activeClients = (clients ?? []).filter((client) => client.status === 'active');
  const endedClients = (clients ?? []).filter((client) => client.status === 'ended');
  const isEmpty = clients && clients.length === 0 && (!invites || invites.length === 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold">{t('clients.title')}</h1>
        <Button size="sm" className="rounded-full font-bold" onClick={() => setCreateOpen(true)}>
          + {t('clients.invite')}
        </Button>
      </div>

      {isPending && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}

      {newClients.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-tint-tx">
            {t('clients.sectionNew')}
          </h2>
          {newClients.map((client) => (
            <NewClientCard key={client.linkId} client={client} />
          ))}
        </section>
      )}

      {activeClients.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('clients.sectionActive')}
          </h2>
          <div className="flex flex-col gap-1.5">
            {activeClients.map((client) => (
              <ClientRow key={client.linkId} client={client} />
            ))}
          </div>
        </section>
      )}

      {endedClients.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('clients.sectionEnded')}
          </h2>
          <div className="flex flex-col gap-1.5">
            {endedClients.map((client) => (
              <EndedRow
                key={client.linkId}
                client={client}
                onRenew={(id) => renew.mutate(id)}
                pending={renew.isPending}
              />
            ))}
          </div>
        </section>
      )}

      {invites && invites.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('clients.pendingInvites')}
          </h2>
          <div className="flex flex-col gap-1.5">
            {invites.map((invite) => (
              <button
                key={invite.id}
                type="button"
                onClick={() => setInviteDetail(invite)}
                className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-card px-3 py-2.5 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">
                    {invite.contactEmail ?? t('clients.inviteNoContact')}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {t('clients.inviteExpires', { date: formatDate(invite.expiresAt) })}
                  </p>
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      )}

      {isEmpty && <EmptyState icon={Users} text={t('clients.empty')} />}

      <BottomSheet
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t('clients.invite')}
        description={t('clients.contactHint')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <Input
            type="email"
            value={contactEmail}
            onChange={(event) => setContactEmail(event.target.value)}
            placeholder={t('clients.contactEmail')}
            className="h-12 rounded-xl bg-surf-2"
          />
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={createInvite.isPending}
            onClick={() => createInvite.mutate()}
          >
            {t('clients.createInvite')}
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={inviteDetail !== null}
        onOpenChange={(open) => !open && setInviteDetail(null)}
        title={t('clients.inviteDialogTitle')}
        description={
          inviteDetail?.contactEmail
            ? t('clients.inviteForContact', {
                email: inviteDetail.contactEmail,
                date: formatDate(inviteDetail.expiresAt),
              })
            : t('clients.inviteDialogHint')
        }
      >
        {inviteDetail && (
          <div className="flex flex-col gap-3 pb-2">
            <p className="break-all rounded-xl bg-surf-2 p-3 text-xs">
              {inviteUrl(inviteDetail.token)}
            </p>
            <Button
              className="h-12 rounded-xl font-bold"
              onClick={() => void copyLink(inviteDetail.token)}
            >
              <Copy className="size-4" />
              {t('clients.copyLink')}
            </Button>
            <Button
              variant="outline"
              className="h-12 rounded-xl font-bold text-bad"
              disabled={revokeInvite.isPending}
              onClick={() => revokeInvite.mutate(inviteDetail.id)}
            >
              {t('clients.revoke')}
            </Button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
