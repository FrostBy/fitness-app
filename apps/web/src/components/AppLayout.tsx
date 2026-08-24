import { NavLink, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Home, MoreHorizontal, TrendingUp, User, Users } from 'lucide-react';
import { Tour } from '@/components/Tour';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { useActiveRole } from '@/lib/role';
import { cn } from '@/lib/utils';

export function AppLayout() {
  const { t } = useTranslation();
  const { isTrainer } = useActiveRole();

  const navItems = [
    { to: '/', label: t('nav.home'), icon: Home, end: true },
    { to: '/calendar', label: t('nav.calendar'), icon: CalendarDays, end: false },
    ...(isTrainer
      ? [
          { to: '/clients', label: t('nav.clients'), icon: Users, end: false },
          { to: '/more', label: t('nav.more'), icon: MoreHorizontal, end: false },
        ]
      : [
          { to: '/progress', label: t('nav.progress'), icon: TrendingUp, end: false },
          { to: '/profile', label: t('nav.profile'), icon: User, end: false },
        ]),
  ];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <main className="flex-1 px-4 pb-28 pt-5">
        <Outlet />
      </main>

      <Tour />
      <UpdatePrompt />

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div
          className={cn(
            'mx-auto grid max-w-md',
            navItems.length === 4 ? 'grid-cols-4' : 'grid-cols-3',
          )}
        >
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              <item.icon className="size-5" />
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
