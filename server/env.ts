import type { CheckoutMode } from '../shared/api';
import type { User } from './users';

export interface Env {
  DB: D1Database;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_ID?: string;
  BATTLE_PASS_MODE?: string;
  BREVO_API_KEY?: string;
  EMAIL_ACCOUNT_ID?: string;
  EMAIL_API_TOKEN?: string;
  EMAIL_FROM?: string;
  EMAIL_MODE?: string;
}

/** Set by functions/api/_middleware.ts. */
export interface Data extends Record<string, unknown> {
  user: User | null;
}

export type Handler = PagesFunction<Env, string, Data>;

/** Stripe wins over the stub. With neither set, the Battle Pass cannot be bought. */
export function checkoutMode(env: Env): CheckoutMode {
  if (env.STRIPE_SECRET_KEY) return 'stripe';
  return env.BATTLE_PASS_MODE === 'stub' ? 'stub' : 'unavailable';
}
