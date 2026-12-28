import type { Env } from './env';
import { ApiError } from './http';

const DAY_MS = 86_400_000;
export const BATTLE_PASS_DAYS = 30;

export const daysAfter = (startMs: number, days: number) => new Date(startMs + days * DAY_MS).toISOString();

/**
 * Activates the Battle Pass until at least `expiresAt`. It never shortens an active Battle Pass,
 * so repeated or late webhook events are harmless.
 */
export async function activateBattlePass(db: D1Database, userId: string, expiresAt: string): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `UPDATE users
       SET battle_pass_active = 1,
           battle_pass_expires_at = MAX(COALESCE(battle_pass_expires_at, ?1), ?1)
       WHERE id = ?2`,
    )
    .bind(expiresAt, userId)
    .run();
  return meta.changes > 0;
}

async function stripe<T>(env: Env, path: string, body?: Record<string, string>, idempotencyKey?: string): Promise<T> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body && new URLSearchParams(body).toString(),
  }).catch(() => null);
  const result = (await response?.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response?.ok || !result) {
    console.error('Stripe request failed', path, response?.status, result?.error?.message);
    throw new ApiError(502, 'Stripe did not respond as expected.', 'Wait one minute, then try again.');
  }
  return result;
}

export interface CheckoutSession {
  id: string;
  url: string | null;
  status: 'open' | 'complete' | 'expired';
  payment_status: string;
  customer: string | null;
  created: number;
}

export const createCheckout = (env: Env, params: Record<string, string>, idempotencyKey: string) =>
  stripe<CheckoutSession>(env, 'checkout/sessions', params, idempotencyKey);

export const readCheckout = (env: Env, id: string) => stripe<CheckoutSession>(env, `checkout/sessions/${encodeURIComponent(id)}`);

export const createBillingPage = async (env: Env, customer: string, returnUrl: string) =>
  (await stripe<{ url: string }>(env, 'billing_portal/sessions', { customer, return_url: returnUrl })).url;

/** True while Stripe can still charge the customer, for example when a renewal failed and Stripe is retrying it. */
export async function hasOpenSubscription(env: Env, customer: string): Promise<boolean> {
  const { data } = await stripe<{ data: { status: string }[] }>(env, `subscriptions?limit=20&customer=${encodeURIComponent(customer)}`);
  return data.some(({ status }) => ['active', 'trialing', 'past_due', 'unpaid', 'paused'].includes(status));
}
