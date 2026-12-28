import { Response } from 'miniflare';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startApp } from './harness';

describe('Cloudflare Email Service', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  const sent: { url: string; auth: string | null; body: any }[] = [];
  let reply: { status: number; body: unknown };

  beforeAll(async () => {
    app = await startApp(
      { EMAIL_ACCOUNT_ID: 'acc', EMAIL_API_TOKEN: 'tok', EMAIL_FROM: 'signin@duo.example', EMAIL_MODE: 'stub' },
      async (request) => {
        sent.push({ url: request.url, auth: request.headers.get('Authorization'), body: await request.json() });
        return Response.json(reply.body, { status: reply.status });
      },
    );
  });
  afterAll(() => app.stop());
  const delivered = { status: 200, body: { success: true, result: { delivered: ['x'], permanent_bounces: [], suppressed_recipients: [] } } };

  test('sends the link by email and never returns it', async () => {
    reply = delivered;
    const response = await app.call('POST', '/api/sign-in-link', { email: 'New@Example.com' });
    expect(response.body).toEqual({ sent: true, test_link: null });
    expect(sent[0]).toMatchObject({
      url: 'https://api.cloudflare.com/client/v4/accounts/acc/email/sending/send', auth: 'Bearer tok',
      body: { to: 'new@example.com', from: { address: 'signin@duo.example' } },
    });
    const token = /\/sign-in#([0-9a-f]{64})\n/.exec(sent[0].body.text)![1];
    expect(sent[0].body.html).toContain(`href="http://localhost/sign-in#${token}"`);
    expect((await app.call('POST', '/api/session', { token })).body).toMatchObject({ me: null, email: 'new@example.com' });
  });

  test('after a fault of the email service a retry works at once, and a bounce waits', async () => {
    reply = { status: 403, body: { success: false, errors: [{ code: 1 }] } };
    expect((await app.call('POST', '/api/sign-in-link', { email: 'retry@example.com' })).status).toBe(502);
    reply = delivered;
    expect((await app.call('POST', '/api/sign-in-link', { email: 'retry@example.com' })).status).toBe(200);
    reply = { status: 200, body: { success: true, result: { permanent_bounces: ['dead@example.com'] } } };
    expect((await app.call('POST', '/api/sign-in-link', { email: 'dead@example.com' })).status).toBe(422);
    expect((await app.call('POST', '/api/sign-in-link', { email: 'dead@example.com' })).status).toBe(429);
  });

  test('failed sends count against the network, and an IPv6 /64 is one network', async () => {
    reply = { status: 500, body: {} };
    const statuses: number[] = [];
    for (let i = 1; i <= 21; i++) {
      statuses.push((await app.call('POST', '/api/sign-in-link', { email: `six${i}@example.com` }, { 'CF-Connecting-IP': `2001:db8:1:2::${i}` })).status);
    }
    expect(statuses.filter((status) => status === 502)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });

  test('a +tag does not lift the limit of an inbox', async () => {
    reply = delivered;
    expect((await app.call('POST', '/api/sign-in-link', { email: 'tag+1@example.com' })).status).toBe(200);
    expect((await app.call('POST', '/api/sign-in-link', { email: 'tag+2@example.com' })).status).toBe(429);
    expect((await app.call('POST', '/api/sign-in-link', { email: 'g.mail@gmail.com' })).status).toBe(200);
    expect((await app.call('POST', '/api/sign-in-link', { email: 'gmail@gmail.com' })).status).toBe(429);
  });

  test('a public link always uses https', async () => {
    reply = delivered;
    await app.mf.dispatchFetch('http://duo.example/api/sign-in-link', { method: 'POST', body: '{"email":"https@example.com"}' });
    expect(sent.at(-1)!.body.text).toContain('https://duo.example/sign-in#');
  });

  test('one IP address can trigger 20 emails an hour', async () => {
    reply = delivered;
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await app.call('POST', '/api/sign-in-link', { email: `ip${i}@example.com` }, { 'CF-Connecting-IP': '203.0.113.9' })).status);
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });
});

test('the stub never works on a public host', async () => {
  const app = await startApp();
  const response = await app.mf.dispatchFetch('https://spikesetters.pages.dev/api/sign-in-link', { method: 'POST', body: '{"email":"a@example.com"}' });
  expect(response.status).toBe(503);
  expect(JSON.stringify(await response.json())).not.toContain('sign-in#');
  await app.stop();
});

test('Brevo sends the link when its key is set', async () => {
  const sent: { url: string; key: string | null; body: any }[] = [];
  let status = 201;
  const app = await startApp({ BREVO_API_KEY: 'key', EMAIL_FROM: 'me@example.com' }, async (request) => {
    sent.push({ url: request.url, key: request.headers.get('api-key'), body: await request.json() });
    return Response.json(status === 201 ? { messageId: '<1>' } : { code: 'unauthorized', message: 'no' }, { status });
  });
  const reply = await app.call('POST', '/api/sign-in-link', { email: 'new@example.com' });
  expect(reply.body).toEqual({ sent: true, test_link: null });
  expect(sent[0]).toMatchObject({
    url: 'https://api.brevo.com/v3/smtp/email', key: 'key',
    body: { sender: { email: 'me@example.com' }, to: [{ email: 'new@example.com' }] },
  });
  expect(sent[0].body).not.toHaveProperty('textContent');
  const token = /sign-in#([0-9a-f]{64})"/.exec(sent[0].body.htmlContent)![1];
  expect((await app.call('POST', '/api/session', { token })).body).toMatchObject({ me: null, email: 'new@example.com' });
  status = 401;
  expect((await app.call('POST', '/api/sign-in-link', { email: 'other@example.com' })).status).toBe(502);
  await app.stop();
});
