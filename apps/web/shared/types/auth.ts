import { z } from 'zod';
import type { ProfileDto } from './profile';

/** The session user: identity plus the required profile. */
export type AuthUser = { id: string; email: string } & ProfileDto;

export const loginSchema = z.object({
  email: z
    .string({ error: 'error.authCredentialsRequired' })
    .trim()
    .min(1, { error: 'error.authCredentialsRequired' }),
  password: z
    .string({ error: 'error.authCredentialsRequired' })
    .min(1, { error: 'error.authCredentialsRequired' }),
});

export type LoginDto = z.infer<typeof loginSchema>;
