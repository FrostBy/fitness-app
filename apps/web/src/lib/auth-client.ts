import { createAuthClient } from 'better-auth/react';
import { inferAdditionalFields, genericOAuthClient } from 'better-auth/client/plugins';

export const authClient = createAuthClient({
  plugins: [
    inferAdditionalFields({
      user: {
        role: { type: 'string' },
      },
    }),
    genericOAuthClient(),
  ],
});
