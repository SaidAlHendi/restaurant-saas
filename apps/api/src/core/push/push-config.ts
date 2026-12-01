import type { Env } from '../../config/env';

export type VapidDetails = { publicKey: string; privateKey: string; subject: string };

/** Null means push is off. */
export function vapidDetails(env: Env): VapidDetails | null {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  } = env;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}
