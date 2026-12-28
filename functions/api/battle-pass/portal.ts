import { createBillingPage } from '../../../server/battle-pass';
import { checkoutMode, type Handler } from '../../../server/env';
import { ApiError, json } from '../../../server/http';
import { requireUser } from '../../../server/users';

/** Opens the Stripe page where the user changes the card or cancels. */
export const onRequestPost: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  if (checkoutMode(env) !== 'stripe' || !user.stripe_customer_id) {
    throw new ApiError(404, 'This account has no billing to manage.', 'Upgrade to the Battle Pass first.');
  }
  const url = await createBillingPage(env, user.stripe_customer_id, `${new URL(request.url).origin}/battle-pass`);
  return json({ url });
};
