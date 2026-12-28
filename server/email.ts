import type { Env } from './env';
import { ApiError } from './http';

export type EmailMode = 'brevo' | 'cloudflare' | 'stub' | 'unavailable';

export const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1';

/**
 * The stub returns the sign-in link to the browser, so it would let anyone into any account.
 * It works only on a local address, whatever the settings say.
 */
export function emailMode(env: Env, request: Request): EmailMode {
  if (env.BREVO_API_KEY && env.EMAIL_FROM) return 'brevo';
  if (env.EMAIL_API_TOKEN && env.EMAIL_ACCOUNT_ID && env.EMAIL_FROM) return 'cloudflare';
  const { hostname } = new URL(request.url);
  return env.EMAIL_MODE === 'stub' && isLocal(hostname) ? 'stub' : 'unavailable';
}

const SUBJECT = 'Sign in to SpikeSetters';
const NOTE = 'The link works once and expires in 1 hour. Ignore this email if you did not ask for it.';
const html = (link: string) =>
  `<p>Open this link to sign in to SpikeSetters:</p><p><a href="${link}">Sign in to SpikeSetters</a></p><p>${NOTE}</p>`;

export async function sendSignInEmail(env: Env, mode: 'brevo' | 'cloudflare', to: string, link: string): Promise<void> {
  const outcome = await (mode === 'brevo' ? sendWithBrevo : sendWithCloudflare)(env, to, link);
  if (outcome === 'refused') throw new ApiError(422, 'This address does not accept email.', 'Enter a different email address.');
  if (outcome === 'failed') throw new ApiError(502, 'The email was not sent.', 'Wait one minute, then try again.');
}

type Outcome = 'sent' | 'refused' | 'failed';

/** Logs why a send failed. Never pass the link or the address. */
function failed(status: number | undefined, reason: unknown): Outcome {
  console.error('Email was not sent', status, JSON.stringify(reason ?? null));
  return 'failed';
}

/** Brevo can send from one confirmed address, so it does not need a domain. It accepts one body type per request. */
async function sendWithBrevo(env: Env, to: string, link: string): Promise<Outcome> {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: env.EMAIL_FROM, name: 'SpikeSetters' },
      to: [{ email: to }],
      subject: SUBJECT,
      htmlContent: html(link),
    }),
  }).catch(() => null);
  if (response?.ok) return 'sent';
  const result = (await response?.json().catch(() => null)) as { code?: string } | null;
  return failed(response?.status, result?.code);
}

/** Uses the REST API of Cloudflare Email Service, because Pages has no email binding. */
async function sendWithCloudflare(env: Env, to: string, link: string): Promise<Outcome> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.EMAIL_ACCOUNT_ID}/email/sending/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.EMAIL_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { address: env.EMAIL_FROM, name: 'SpikeSetters' },
      to,
      subject: SUBJECT,
      text: `Open this link to sign in to SpikeSetters:\n\n${link}\n\n${NOTE}\n`,
      html: html(link),
    }),
  }).catch(() => null);
  const result = (await response?.json().catch(() => null)) as {
    success?: boolean;
    errors?: unknown;
    result?: { permanent_bounces?: string[]; suppressed_recipients?: unknown[] };
  } | null;
  if ((result?.result?.permanent_bounces?.length ?? 0) + (result?.result?.suppressed_recipients?.length ?? 0) > 0) return 'refused';
  return response?.ok && result?.success ? 'sent' : failed(response?.status, result?.errors);
}
