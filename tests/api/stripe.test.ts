import { Response } from 'miniflare';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { signStripe, startApp, WEBHOOK_SECRET } from './harness';

const DAY = 86_400_000;
const nowSeconds = () => Math.floor(Date.now() / 1000);

describe('Stripe', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  const sent: { url: string; body: URLSearchParams; key: string | null; auth: string | null }[] = [];
  let failNext = false;
  let subscriptions: { status: string }[] = [];
  let session = { status: 'open', payment_status: 'unpaid' };
  let serial = 0;

  beforeAll(async () => {
    app = await startApp(
      { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, BATTLE_PASS_MODE: 'stub', EMAIL_MODE: 'stub' },
      async (request) => {
        sent.push({
          url: request.url, body: new URLSearchParams(await request.text()),
          key: request.headers.get('Idempotency-Key'), auth: request.headers.get('Authorization'),
        });
        if (failNext) {
          failNext = false;
          return Response.json({ error: { message: 'no' } }, { status: 402 });
        }
        if (request.url.includes('/subscriptions?')) return Response.json({ data: subscriptions });
        if (/\/sessions\/cs_/.test(request.url)) {
          return Response.json({ id: 'cs_old', url: session.status === 'open' ? 'https://stripe.test/open' : null, customer: 'cus_9', created: nowSeconds(), ...session });
        }
        return Response.json({ id: `cs_${++serial}`, url: 'https://stripe.test/page' });
      },
    );
  });
  afterAll(() => app.stop());

  const webhook = (event: object, headers?: Record<string, string>) => {
    const payload = JSON.stringify(event);
    return app.call('POST', '/api/battle-pass/webhook', payload, headers ?? signStripe(payload));
  };
  const completed = (userId: string, patch = {}, created = nowSeconds()) => ({
    id: 'evt_1', type: 'checkout.session.completed', created,
    data: { object: { client_reference_id: userId, payment_status: 'paid', customer: 'cus_1', ...patch } },
  });

  test('checkout returns a Stripe URL for $5 a month and does not activate', async () => {
    const me = await app.signUp();
    const reply = await me.call('POST', '/api/battle-pass/checkout');
    expect(reply.body).toEqual({ battle_pass_active: false, battle_pass_expires_at: null, checkout_url: 'https://stripe.test/page' });
    const request = sent.at(-1)!;
    expect(request.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(request.auth).toBe('Bearer sk_test_x');
    expect(Object.fromEntries(request.body)).toMatchObject({
      mode: 'subscription', client_reference_id: me.id,
      'line_items[0][price_data][unit_amount]': '500', 'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][recurring][interval]': 'month', 'subscription_data[metadata][user_id]': me.id,
      success_url: 'http://localhost/battle-pass?checkout=success',
    });
    const again = await me.call('POST', '/api/battle-pass/checkout');
    expect(again.body.checkout_url).toBe('https://stripe.test/open'); // The same page, so the user cannot pay twice.
    expect(sent.at(-1)!.url).toMatch(/\/checkout\/sessions\/cs_\d+$/);
    expect((await me.call('GET', '/api/me')).body.battle_pass_active).toBe(false);
  });

  test('a Stripe failure returns 502 with a next step', async () => {
    const me = await app.signUp();
    failNext = true;
    const reply = await me.call('POST', '/api/battle-pass/checkout');
    expect(reply.status).toBe(502);
    expect(reply.body.next_step).toBeTruthy();
  });

  test('a signed payment event activates for 30 days, and a resend changes nothing', async () => {
    const me = await app.signUp();
    const created = nowSeconds() - 3600;
    const event = completed(me.id, {}, created);
    expect((await webhook(event)).body).toEqual({ received: true, battle_pass_active: true });
    const first = (await me.call('GET', '/api/me')).body;
    expect(first).toMatchObject({ battle_pass_active: true, swipes_remaining: null, can_manage_billing: true });
    expect(Date.parse(first.battle_pass_expires_at)).toBe(created * 1000 + 30 * DAY);
    await webhook(event);
    expect((await me.call('GET', '/api/me')).body.battle_pass_expires_at).toBe(first.battle_pass_expires_at);

    expect((await me.call('POST', '/api/battle-pass/portal')).body).toEqual({ url: 'https://stripe.test/page' });
    expect(sent.at(-1)!.body.get('customer')).toBe('cus_1');
    const calls = sent.length;
    expect((await me.call('POST', '/api/battle-pass/checkout')).body).toMatchObject({ battle_pass_active: true, checkout_url: null });
    expect(sent).toHaveLength(calls);
  });

  test('a paid checkout with a lost webhook activates instead of selling again', async () => {
    const me = await app.signUp();
    await me.call('POST', '/api/battle-pass/checkout');
    session = { status: 'complete', payment_status: 'unpaid' };
    expect((await me.call('POST', '/api/battle-pass/checkout')).status).toBe(409);
    session = { status: 'complete', payment_status: 'paid' };
    const reply = await me.call('POST', '/api/battle-pass/checkout');
    expect(reply.body).toMatchObject({ battle_pass_active: true, checkout_url: null });
    expect((await me.call('GET', '/api/me')).body).toMatchObject({ battle_pass_active: true, can_manage_billing: true });

    const other = await app.signUp();
    await other.call('POST', '/api/battle-pass/checkout');
    session = { status: 'expired', payment_status: 'unpaid' };
    expect((await other.call('POST', '/api/battle-pass/checkout')).body.checkout_url).toBe('https://stripe.test/page');
    session = { status: 'open', payment_status: 'unpaid' };
  });

  test('a lapsed subscriber with an open subscription goes to billing, not to a second subscription', async () => {
    const me = await app.signUp();
    await webhook(completed(me.id, {}, nowSeconds() - 32 * 86_400));
    expect((await me.call('GET', '/api/me')).body).toMatchObject({ battle_pass_active: false, can_manage_billing: true });
    subscriptions = [{ status: 'past_due' }];
    await me.call('POST', '/api/battle-pass/checkout');
    expect(sent.at(-1)!.url).toContain('/billing_portal/sessions');
    subscriptions = [];
    await me.call('POST', '/api/battle-pass/checkout');
    expect(sent.at(-1)!.url).toContain('/checkout/sessions');
  });

  test('bad, stale and missing signatures are rejected', async () => {
    const me = await app.signUp();
    const event = completed(me.id);
    const payload = JSON.stringify(event);
    for (const headers of [
      {}, signStripe(payload, 'whsec_wrong'), signStripe(payload, WEBHOOK_SECRET, nowSeconds() - 600),
      signStripe(`${payload} `), { 'Stripe-Signature': 't=abc,v1=00' }, { 'Stripe-Signature': 'garbage' },
    ]) {
      expect((await webhook(event, headers as Record<string, string>)).status).toBe(400);
    }
    expect((await me.call('GET', '/api/me')).body.battle_pass_active).toBe(false);
  });

  test('unpaid, unrelated and unknown-user events change nothing but return 200', async () => {
    const me = await app.signUp();
    for (const event of [
      completed(me.id, { payment_status: 'unpaid' }), completed('missing-user'),
      { id: 'evt', type: 'customer.created', created: nowSeconds(), data: { object: {} } },
    ]) {
      expect(await webhook(event)).toMatchObject({ status: 200, body: { battle_pass_active: false } });
    }
    expect((await me.call('GET', '/api/me')).body.battle_pass_active).toBe(false);
  });

  test.each([
    ['current', (id: string) => ({ parent: { subscription_details: { metadata: { user_id: id } } } })],
    ['older', (id: string) => ({ subscription_details: { metadata: { user_id: id } } })],
  ])('a renewal invoice (%s API shape) covers a 31-day period', async (_name, details) => {
    const me = await app.signUp();
    const end = nowSeconds() + 31 * 86_400;
    await webhook({
      id: 'evt_2', type: 'invoice.paid', created: nowSeconds(),
      data: { object: { customer: 'cus_2', lines: { data: [{ period: { end } }] }, ...details(me.id) } },
    });
    const { body } = await me.call('GET', '/api/me');
    expect(body.battle_pass_active).toBe(true);
    expect(Date.parse(body.battle_pass_expires_at)).toBe(end * 1000 + DAY);
  });
});

describe('without Stripe or stub mode', () => {
  test('checkout and webhook refuse, so nobody gets a free Battle Pass', async () => {
    const app = await startApp({ EMAIL_MODE: 'stub' });
    const me = await app.signUp();
    expect(me.me.checkout_mode).toBe('unavailable');
    expect((await me.call('POST', '/api/battle-pass/checkout')).status).toBe(503);
    const event = { type: 'checkout.session.completed', data: { object: { client_reference_id: me.id, payment_status: 'paid' } } };
    expect((await app.call('POST', '/api/battle-pass/webhook', event)).status).toBe(503);
    expect((await me.call('GET', '/api/me')).body.battle_pass_active).toBe(false);
    await app.stop();
  });
});

describe('stub webhook', () => {
  test('activates without a signature', async () => {
    const app = await startApp();
    const me = await app.signUp();
    const event = { type: 'checkout.session.completed', data: { object: { client_reference_id: me.id, payment_status: 'paid' } } };
    expect((await app.call('POST', '/api/battle-pass/webhook', event)).body.battle_pass_active).toBe(true);
    await app.stop();
  });
});
