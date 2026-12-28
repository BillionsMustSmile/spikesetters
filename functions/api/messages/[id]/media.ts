import type { Handler } from '../../../../server/env';
import { ApiError } from '../../../../server/http';
import { requireUser } from '../../../../server/users';

/** Decodes the stored base64. A binary response lets the browser cache it and load it lazily. */
export const onRequestGet: Handler = async ({ env, data, params }) => {
  const user = requireUser(data.user);
  const row = await env.DB.prepare(
    `SELECT m.media_type, m.media_base64
     FROM messages m JOIN matches x ON x.id = m.match_id
     WHERE m.id = ?1 AND ?2 IN (x.user_a_id, x.user_b_id) AND m.media_base64 IS NOT NULL`,
  )
    .bind(String(params.id), user.id)
    .first<{ media_type: string; media_base64: string }>();
  if (!row) throw new ApiError(404, 'This image no longer exists.', 'Reload the chat.');

  return new Response(Uint8Array.fromBase64(row.media_base64), {
    headers: {
      'Content-Type': row.media_type,
      'Cache-Control': 'private, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", // For a direct visit to this URL.
    },
  });
};
