import type { CheckoutResult } from '../../../shared/api';
import { activateBattlePass, BATTLE_PASS_DAYS, createBillingPage, createCheckout, daysAfter, hasOpenSubscription, readCheckout } from '../../../server/battle-pass';
import { checkoutMode, type Env, type Handler } from '../../../server/env';
import { ApiError, json } from '../../../server/http';
import { readUser, requireUser, type User } from '../../../server/users';

const PRICE_CENTS = '500';

/** Returns the Stripe page to open, or null when an earlier payment turned out to be complete. */
async function stripePage(env: Env, user: User, origin: string): Promise<string | null> {
  const customer = user.stripe_customer_id;
  if (customer && (await hasOpenSubscription(env, customer))) {
    // The last renewal failed. The user fixes the card there. A new checkout would charge twice.
    return createBillingPage(env, customer, `${origin}/battle-pass`);
  }

  // The user may have paid already, with the webhook late or lost. Ask Stripe before selling again.
  const last = user.checkout_session_id ? await readCheckout(env, user.checkout_session_id) : null;
  if (last?.status === 'open' && last.url) return last.url;
  if (last?.status === 'complete' && !customer) {
    if (last.payment_status !== 'paid') {
      throw new ApiError(409, 'Stripe is still processing your payment.', 'Check again later. Do not pay again.');
    }
    await activateBattlePass(env.DB, user.id, daysAfter(last.created * 1000, BATTLE_PASS_DAYS));
    await env.DB.prepare('UPDATE accounts SET stripe_customer_id = ? WHERE user_id = ?').bind(last.customer, user.id).run();
    return null;
  }

  const price: Record<string, string> = env.STRIPE_PRICE_ID
    ? { 'line_items[0][price]': env.STRIPE_PRICE_ID }
    : {
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': PRICE_CENTS,
        'line_items[0][price_data][recurring][interval]': 'month',
        'line_items[0][price_data][product_data][name]': 'Battle Pass',
      };
  const session = await createCheckout(
    env,
    {
      mode: 'subscription',
      ...price,
      'line_items[0][quantity]': '1',
      client_reference_id: user.id,
      'subscription_data[metadata][user_id]': user.id,
      ...(customer ? { customer } : {}),
      success_url: `${origin}/battle-pass?checkout=success`,
      cancel_url: `${origin}/battle-pass?checkout=cancelled`,
    },
    // Two simultaneous clicks share this key, so Stripe creates one page for both.
    `battle-pass:${user.id}:${customer ?? 'new'}:${last?.id ?? 'first'}:${origin}`,
  );
  await env.DB.prepare('UPDATE accounts SET checkout_session_id = ? WHERE user_id = ?').bind(session.id, user.id).run();
  return session.url;
}

export const onRequestPost: Handler = async ({ request, env, data }) => {
  let user = requireUser(data.user);
  const mode = checkoutMode(env);
  let checkout_url: string | null = null;

  if (user.battle_pass_active === 1) {
    // Already active: a second checkout would start a second subscription.
  } else if (mode === 'stub') {
    await activateBattlePass(env.DB, user.id, daysAfter(Date.now(), BATTLE_PASS_DAYS));
    user = await readUser(env.DB, user.id);
  } else if (mode === 'stripe') {
    checkout_url = await stripePage(env, user, new URL(request.url).origin);
    if (!checkout_url) user = await readUser(env.DB, user.id);
  } else {
    throw new ApiError(503, 'Battle Pass checkout is not set up.', 'Try again later.');
  }

  const result: CheckoutResult = {
    battle_pass_active: user.battle_pass_active === 1,
    battle_pass_expires_at: user.battle_pass_active === 1 ? user.battle_pass_expires_at : null,
    checkout_url,
  };
  return json(result);
};
