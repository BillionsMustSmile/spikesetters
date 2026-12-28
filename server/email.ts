import type { Env } from './env';
import { ApiError } from './http';

export type EmailMode = 'cloudflare' | 'stub' | 'unavailable';

export const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1';

/**
 * The stub returns the sign-in link to the browser, so it would let anyone into any account.
 * It works only on a local address, whatever the settings say.
 */
export function emailMode(env: Env, request: Request): EmailMode {
  if (env.EMAIL_API_TOKEN && env.EMAIL_ACCOUNT_ID && env.EMAIL_FROM) return 'cloudflare';
  const { hostname } = new URL(request.url);
  return env.EMAIL_MODE === 'stub' && isLocal(hostname) ? 'stub' : 'unavailable';
}

/** Sends the link through the REST API of Cloudflare Email Service. Pages has no email binding. */
export async function sendSignInEmail(env: Env, to: string, link: string): Promise<void> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.EMAIL_ACCOUNT_ID}/email/sending/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.EMAIL_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { address: env.EMAIL_FROM, name: 'SpikeSetters' },
      to,
      subject: 'Sign in to SpikeSetters',
      text: `Open this link to sign in to SpikeSetters:\n\n${link}\n\nThe link works once and expires in 1 hour. Ignore this email if you did not ask for it.\n`,
      html: `<p>Open this link to sign in to SpikeSetters:</p><p><a href="${link}">Sign in to SpikeSetters</a></p><p>The link works once and expires in 1 hour. Ignore this email if you did not ask for it.</p>`,
    }),
  }).catch(() => null);
  const result = (await response?.json().catch(() => null)) as {
    success?: boolean;
    errors?: unknown;
    result?: { permanent_bounces?: string[]; suppressed_recipients?: unknown[] };
  } | null;
  const refused = (result?.result?.permanent_bounces?.length ?? 0) + (result?.result?.suppressed_recipients?.length ?? 0) > 0;
  if (response?.ok && result?.success && !refused) return;
  console.error('Email was not sent', response?.status, JSON.stringify(result?.errors ?? null)); // Never log the link.
  if (refused) throw new ApiError(422, 'This address does not accept email.', 'Enter a different email address.');
  throw new ApiError(502, 'The email was not sent.', 'Wait one minute, then try again.');
}
