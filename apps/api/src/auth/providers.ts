import { APIError } from 'better-auth/api';
import type { GenericOAuthConfig } from 'better-auth/plugins';
import type { Env } from '../config/env';

/**
 * Accounts are keyed by email (that is also how a social login links to an
 * existing account), so a provider that hides it can't be signed in with.
 * Fail loudly with a code the UI can explain instead of dying on the insert.
 */
function requireEmail(email: string | undefined, provider: string): string {
  if (!email) {
    throw new APIError('BAD_REQUEST', { message: 'OAUTH_EMAIL_REQUIRED', provider });
  }
  return email;
}

interface YandexProfile {
  id: string;
  login: string;
  default_email?: string;
  real_name?: string;
  display_name?: string;
  is_avatar_empty?: boolean;
  default_avatar_id?: string;
}

interface VkUserInfo {
  user?: {
    user_id: string;
    first_name?: string;
    last_name?: string;
    avatar?: string;
    email?: string;
  };
}

export function buildGenericOAuthConfigs(env: Env): GenericOAuthConfig[] {
  const configs: GenericOAuthConfig[] = [];

  if (env.YANDEX_CLIENT_ID && env.YANDEX_CLIENT_SECRET) {
    configs.push({
      providerId: 'yandex',
      clientId: env.YANDEX_CLIENT_ID,
      clientSecret: env.YANDEX_CLIENT_SECRET,
      authorizationUrl: 'https://oauth.yandex.ru/authorize',
      tokenUrl: 'https://oauth.yandex.ru/token',
      userInfoUrl: 'https://login.yandex.ru/info?format=json',
      scopes: ['login:email', 'login:info', 'login:avatar'],
      mapProfileToUser: (profile) => {
        const p = profile as unknown as YandexProfile;
        return {
          name: p.real_name ?? p.display_name ?? p.login,
          email: requireEmail(p.default_email, 'yandex'),
          image:
            p.is_avatar_empty || !p.default_avatar_id
              ? undefined
              : `https://avatars.yandex.net/get-yapic/${p.default_avatar_id}/islands-200`,
        };
      },
    });
  }

  if (env.VK_CLIENT_ID && env.VK_CLIENT_SECRET) {
    configs.push({
      providerId: 'vk',
      clientId: env.VK_CLIENT_ID,
      clientSecret: env.VK_CLIENT_SECRET,
      authorizationUrl: 'https://id.vk.com/authorize',
      tokenUrl: 'https://id.vk.com/oauth2/auth',
      pkce: true,
      scopes: ['email'],
      getUserInfo: async (tokens) => {
        const response = await fetch('https://id.vk.com/oauth2/user_info', {
          headers: { Authorization: `Bearer ${tokens.accessToken}` },
        });
        const data = (await response.json()) as VkUserInfo;
        if (!data.user) return null;
        const email = requireEmail(data.user.email, 'vk');
        return {
          id: data.user.user_id,
          name: [data.user.first_name, data.user.last_name].filter(Boolean).join(' '),
          email,
          image: data.user.avatar,
          emailVerified: true,
        };
      },
    });
  }

  return configs;
}
