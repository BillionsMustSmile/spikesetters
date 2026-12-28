import type { SignInLinkResult } from '../../shared/api';
import { inboxOf, networkOf, parseEmail } from '../../shared/email';
import { randomToken, sha256 } from '../../server/crypto';
import { emailMode, isLocal, sendSignInEmail } from '../../server/email';
import type { Handler } from '../../server/env';
import { ApiError, json, readJson } from '../../server/http';

/** Links work for the same hour that this limit counts. Someone else can use up the limit, but the owner then has 5 working links. */
const PER_INBOX_PER_HOUR = 5;
const PER_IP_PER_HOUR = 20;

/** Emails a sign-in link. The answer is the same for known and unknown addresses. */
export const onRequestPost: Handler = async ({ request, env }) => {
  const email = parseEmail((await readJson(request)).email);
  if (!email) {
    throw new ApiError(400, 'This is not an email address.', 'Check the address, then try again.', {
      fields: { email: 'Enter an email address.' },
    });
  }
  const mode = emailMode(env, request);
  if (mode === 'unavailable') throw new ApiError(503, 'Email sign-in is not set up.', 'Try again later.');

  const db = env.DB;
  const token = randomToken();
  const tokenHash = await sha256(token);
  const ip = mode === 'stub' ? null : request.headers.get('CF-Connecting-IP');
  const [, inserted] = await db.batch([
    db.prepare(`DELETE FROM email_tokens WHERE created_at < datetime('now', '-1 day')`),
    db
      .prepare(
        `INSERT INTO email_tokens (token_hash, email, inbox, purpose, ip_hash, expires_at)
         SELECT ?1, ?2, ?4, 'sign-in', ?3, datetime('now', '+1 hour')
         WHERE NOT EXISTS (SELECT 1 FROM email_tokens
                           WHERE inbox = ?4 AND purpose = 'sign-in' AND failed_at IS NULL AND created_at > datetime('now', '-60 seconds'))
           AND (SELECT COUNT(*) FROM email_tokens
                WHERE inbox = ?4 AND purpose = 'sign-in' AND failed_at IS NULL AND created_at > datetime('now', '-1 hour')) < ${PER_INBOX_PER_HOUR}
           AND (?3 IS NULL OR (SELECT COUNT(*) FROM email_tokens
                               WHERE ip_hash = ?3 AND created_at > datetime('now', '-1 hour')) < ${PER_IP_PER_HOUR})`,
      )
      .bind(tokenHash, email, ip && (await sha256(networkOf(ip))), inboxOf(email)),
  ]);
  if (inserted.meta.changes === 0) {
    throw new ApiError(429, 'Too many sign-in links were requested.', 'Open the last link you received, or try again later.');
  }

  // The token sits after #, so browsers never send it to a server or in a Referer header.
  const url = new URL(request.url);
  if (!isLocal(url.hostname)) url.protocol = 'https:';
  const link = `${url.origin}/sign-in#${token}`;
  if (mode === 'cloudflare') {
    try {
      await sendSignInEmail(env, email, link);
    } catch (error) {
      // The row stays, so repeated failures still reach a limit. After a fault of the service, a retry may start at once.
      const column = error instanceof ApiError && error.status === 422 ? 'used_at' : 'failed_at';
      await db.prepare(`UPDATE email_tokens SET ${column} = datetime('now') WHERE token_hash = ?`).bind(tokenHash).run();
      throw error;
    }
  }
  const result: SignInLinkResult = { sent: mode === 'cloudflare', test_link: mode === 'stub' ? link : null };
  return json(result);
};
