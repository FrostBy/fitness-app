import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';

const CALLBACK_URL = '/';
// OAuth failures happen during the provider redirect, not in the call below —
// better-auth sends the user here with ?error=… , which LoginPage explains.
const ERROR_CALLBACK_URL = '/login';

const PROVIDERS = [
  { id: 'google' as const, label: 'G', className: 'text-foreground' },
  { id: 'yandex' as const, label: 'Я', className: 'text-[#fc3f1d]' },
  { id: 'vk' as const, label: 'VK', className: 'text-[#0077ff]' },
];

export function SocialButtons({ onError }: { onError: (message: string) => void }) {
  const { t } = useTranslation();

  const signIn = async (providerId: 'google' | 'yandex' | 'vk') => {
    const { error } =
      providerId === 'google'
        ? await authClient.signIn.social({
            provider: 'google',
            callbackURL: CALLBACK_URL,
            errorCallbackURL: ERROR_CALLBACK_URL,
          })
        : await authClient.signIn.oauth2({
            providerId,
            callbackURL: CALLBACK_URL,
            errorCallbackURL: ERROR_CALLBACK_URL,
          });
    if (error) onError(t('auth.errors.generic'));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t('auth.orContinueWith')}
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {PROVIDERS.map((provider) => (
          <Button
            key={provider.id}
            type="button"
            variant="outline"
            className={`h-12 bg-card text-base font-bold ${provider.className}`}
            onClick={() => void signIn(provider.id)}
          >
            {provider.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
