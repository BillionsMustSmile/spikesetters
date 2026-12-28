import { activateBattlePass, BATTLE_PASS_DAYS, daysAfter } from '../../../server/battle-pass';
import { verifyStripeSignature } from '../../../server/crypto';
import { checkoutMode, type Handler } from '../../../server/env';
import { ApiError, json, readText } from '../../../server/http';

interface StripeEvent {
  type?: string;
  created?: number;
  data?: {
    object?: {
      client_reference_id?: string | null;
      payment_status?: string;
      customer?: string | null;
      lines?: { data?: { period?: { end?: number } }[] };
      parent?: { subscription_details?: { metadata?: { user_id?: string } | null } | null } | null; // API 2025-03-31 and later
      subscription_details?: { metadata?: { user_id?: string } | null } | null; // Earlier API versions
    };
  };
}

export const onRequestPost: Handler = async ({ request, env }) => {
  const payload = await readText(request, 512_000);
  const mode = checkoutMode(env);

  if (mode === 'stripe') {
    if (!env.STRIPE_WEBHOOK_SECRET) {
      throw new ApiError(503, 'The webhook secret is not set.', 'Set STRIPE_WEBHOOK_SECRET, then resend the event.');
    }
    if (!(await verifyStripeSignature(payload, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) {
      throw new ApiError(400, 'The Stripe signature is not valid.', 'Check the webhook signing secret.');
    }
  } else if (mode !== 'stub') {
    throw new ApiError(503, 'Battle Pass checkout is not set up.', 'Set the Stripe secrets, then resend the event.');
  }

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    throw new ApiError(400, 'The event is not valid JSON.', 'Send a Stripe event.');
  }

  const object = event?.data?.object;
  // Counting from the event time gives a resent event the same expiry as the first delivery.
  const paidAt = (event?.created ?? Date.now() / 1000) * 1000;
  let expiresAt = daysAfter(paidAt, BATTLE_PASS_DAYS);
  let userId: string | null | undefined;

  switch (event?.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (object?.payment_status === 'paid') userId = object.client_reference_id;
      break;
    case 'invoice.paid': {
      userId = (object?.parent?.subscription_details ?? object?.subscription_details)?.metadata?.user_id;
      // A 31-day month outlasts 30 days, and Stripe collects a renewal about an hour after the period ends.
      const periodEnd = Math.max(0, ...(object?.lines?.data ?? []).map((line) => line.period?.end ?? 0));
      const coversPeriod = daysAfter(periodEnd * 1000, 1);
      if (coversPeriod > expiresAt) expiresAt = coversPeriod;
      break;
    }
  }

  // Events that do not concern a user still get 200. Any other status makes Stripe resend them.
  if (!userId) return json({ received: true, battle_pass_active: false });

  const activated = await activateBattlePass(env.DB, userId, expiresAt);
  if (activated && object?.customer) {
    await env.DB.prepare('UPDATE accounts SET stripe_customer_id = ? WHERE user_id = ?').bind(object.customer, userId).run();
  }
  return json({ received: true, battle_pass_active: activated });
};
