import type { ProfileDto } from './profile';

declare module '#auth-utils' {
  /** Session user; mirrors `AuthUser` in `./auth.ts`. */
  interface User {
    id: string;
    email: string;
    displayName: ProfileDto['displayName'];
    timezone: ProfileDto['timezone'];
  }
}
