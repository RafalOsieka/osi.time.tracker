import { createError } from 'nuxt/server';
import type { ApiMessage } from '../types/api-message';

/** Ends the request with `status` and a `messageKey` the client translates. */
export function reject(status: number, messageKey: string): never {
  throw createError({ status, data: { messageKey } satisfies ApiMessage });
}
