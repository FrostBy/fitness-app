import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AppLogo } from '@/components/AppLogo';
import { LanguageToggle } from '@/components/LanguageToggle';
import { SocialButtons } from '@/components/SocialButtons';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

type Role = 'trainer' | 'client';

export default function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') ?? '/';
  const [role, setRole] = useState<Role>('client');
  const [formError, setFormError] = useState<string | null>(null);

  const schema = z.object({
    name: z.string().min(1, t('auth.errors.nameRequired')),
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
    const { error } = await authClient.signUp.email({
      name: values.name,
      email: values.email,
      password: values.password,
      role,
    });
    if (error) {
      setFormError(
        error.code === 'USER_ALREADY_EXISTS'
          ? t('auth.errors.emailExists')
          : t('auth.errors.generic'),
      );
      return;
    }
    navigate(redirect, { replace: true });
  };

  const roleOptions: { value: Role; label: string }[] = [
    { value: 'client', label: t('auth.roleClient') },
    { value: 'trainer', label: t('auth.roleTrainer') },
  ];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-10">
      <LanguageToggle compact />

      <AppLogo />
      <form className="flex flex-col gap-3" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="flex flex-col gap-1.5">
          <Label className="px-1 text-xs text-muted-foreground">{t('auth.roleLabel')}</Label>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-surf-2 p-1">
            {roleOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setRole(option.value)}
                className={cn(
                  'min-h-11 rounded-lg text-sm font-bold transition-colors',
                  role === option.value
                    ? 'bg-card text-tint-tx shadow-sm'
                    : 'text-muted-foreground',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <Input
          id="name"
          autoComplete="name"
          placeholder={t('auth.name')}
          className="h-13 rounded-xl bg-card px-4"
          {...register('name')}
        />
        {errors.name && <p className="px-1 text-sm text-bad">{errors.name.message}</p>}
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
          autoComplete="new-password"
          placeholder={t('auth.password')}
          className="h-13 rounded-xl bg-card px-4"
          {...register('password')}
        />
        {errors.password && <p className="px-1 text-sm text-bad">{errors.password.message}</p>}
        {formError && <p className="px-1 text-sm text-bad">{formError}</p>}
        <Button type="submit" disabled={isSubmitting} className="h-13 rounded-xl text-base font-bold">
          {isSubmitting ? t('auth.loading') : t('auth.signUp')}
        </Button>
      </form>
      <SocialButtons onError={setFormError} />
      <p className="text-center text-sm text-muted-foreground">
        {t('auth.haveAccount')}{' '}
        <Link to={{ pathname: '/login', search: location.search }} className="font-bold text-tint-tx">
          {t('auth.signIn')}
        </Link>
      </p>
    </main>
  );
}
