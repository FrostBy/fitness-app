import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AppLogo } from '@/components/AppLogo';
import { LanguageToggle } from '@/components/LanguageToggle';
import { SocialButtons } from '@/components/SocialButtons';
import { authClient } from '@/lib/auth-client';

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') ?? '/';
  // A failed social sign-in redirects back here with ?error=… (see SocialButtons).
  const oauthError = searchParams.get('error');
  const [formError, setFormError] = useState<string | null>(null);
  const shownError =
    formError ??
    (oauthError
      ? oauthError.includes('OAUTH_EMAIL_REQUIRED')
        ? t('auth.errors.oauthNoEmail')
        : t('auth.errors.generic')
      : null);

  const schema = z.object({
    email: z.string().email(t('auth.errors.emailInvalid')),
    password: z.string().min(8, t('auth.errors.passwordTooShort')),
  });
  type FormValues = z.infer<typeof schema>;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    const { error } = await authClient.signIn.email({
      email: values.email,
      password: values.password,
    });
    if (error) {
      setFormError(
        error.code === 'INVALID_EMAIL_OR_PASSWORD'
          ? t('auth.errors.invalidCredentials')
          : t('auth.errors.generic'),
      );
      return;
    }
    navigate(redirect, { replace: true });
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-6 py-10">
      <LanguageToggle compact />

      <AppLogo />
      <form className="flex flex-col gap-3" onSubmit={handleSubmit(onSubmit)} noValidate>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder={t('auth.email')}
          className="h-13 rounded-xl bg-card px-4"
          {...register('email')}
        />
        {errors.email && <p className="px-1 text-sm text-bad">{errors.email.message}</p>}
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          placeholder={t('auth.password')}
          className="h-13 rounded-xl bg-card px-4"
          {...register('password')}
        />
        {errors.password && <p className="px-1 text-sm text-bad">{errors.password.message}</p>}
        {shownError && <p className="px-1 text-sm text-bad">{shownError}</p>}
        <Button type="submit" disabled={isSubmitting} className="h-13 rounded-xl text-base font-bold">
          {isSubmitting ? t('auth.loading') : t('auth.signIn')}
        </Button>
      </form>
      <SocialButtons onError={setFormError} />
      <p className="text-center text-sm text-muted-foreground">
        {t('auth.noAccount')}{' '}
        <Link
          to={{ pathname: '/register', search: location.search }}
          className="font-bold text-tint-tx"
        >
          {t('auth.signUp')}
        </Link>
      </p>
    </main>
  );
}
