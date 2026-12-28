import type { MessagePage } from '../../../shared/api';
import { base64Bytes, DATABASE_MEDIA_CAP_BYTES, MEDIA_MAX_BYTES, MEDIA_MAX_LABEL, MEDIA_PER_DAY, MESSAGE_MAX, MESSAGE_PAGE, MESSAGES_PER_MINUTE, sniffMediaType } from '../../../shared/chat';
import type { Handler } from '../../../server/env';
import { ApiError, json, readJson } from '../../../server/http';
import { MESSAGE_COLUMNS, requireMatch, toMessage, type MessageRow } from '../../../server/messages';
import { requireUser } from '../../../server/users';

/** The newest messages, those after `after`, or the page before `before`. */
export const onRequestGet: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const params = new URL(request.url).searchParams;
  const matchId = await requireMatch(env.DB, params.get('match_id'), user.id);
  const after = params.get('after');
  const before = params.get('before');
  const cursor = Number(after ?? before ?? 0);
  if (!Number.isInteger(cursor) || cursor < 0) {
    throw new ApiError(400, 'The message cursor is not valid.', 'Send the id of a message.');
  }

  const { results } = await env.DB.prepare(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
     WHERE match_id = ?1 AND ${after !== null ? 'id > ?2' : before !== null ? 'id < ?2' : '?2 = 0'}
     ORDER BY id ${after !== null ? 'ASC' : 'DESC'}
     LIMIT ${MESSAGE_PAGE + 1}`,
  )
    .bind(matchId, cursor)
    .all<MessageRow>();

  const rows = results.slice(0, MESSAGE_PAGE);
  if (after === null) rows.reverse();
  const page: MessagePage = {
    messages: rows.map((row) => toMessage(row, user.id)),
    has_more: results.length > MESSAGE_PAGE,
  };
  return json(page);
};

/** Larger than any valid message: a full-size image as base64 plus its text. */
const MAX_BODY_BYTES = 2_000_000;

export const onRequestPost: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const input = await readJson(request, MAX_BODY_BYTES);
  const matchId = await requireMatch(env.DB, input.match_id, user.id);

  const body = typeof input.body === 'string' ? input.body.trim() : '';
  const clientId = typeof input.client_id === 'string' ? input.client_id : '';
  const media = input.media_base64 ?? null;
  if (!/^[\w-]{8,64}$/.test(clientId)) {
    throw new ApiError(400, 'The message has no valid client_id.', 'Send a new UUID with each message.');
  }
  if (!body && media === null) throw new ApiError(400, 'The message is empty.', 'Enter text or attach an image.');
  if ([...body].length > MESSAGE_MAX) {
    throw new ApiError(400, 'The message is too long.', `Shorten it to ${MESSAGE_MAX} characters.`);
  }

  let mediaType: string | null = null;
  if (media !== null) {
    if (typeof media !== 'string' || media.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(media)) {
      throw new ApiError(400, 'The image is not valid base64.', 'Attach the image again.');
    }
    if (base64Bytes(media) > MEDIA_MAX_BYTES) {
      throw new ApiError(413, 'The image is too large.', `Attach an image under ${MEDIA_MAX_LABEL}.`);
    }
    mediaType = sniffMediaType(media);
    if (!mediaType) throw new ApiError(415, 'The file is not a supported image.', 'Attach a PNG, JPEG, WebP or GIF.');
    const { meta } = await env.DB.prepare('SELECT 1').run();
    if (meta.size_after > DATABASE_MEDIA_CAP_BYTES) throw new ApiError(503, 'Image storage is full.', 'Send text instead.');
  }

  // The unique client_id makes a retried send return the stored message.
  const [, saved] = await env.DB.batch<MessageRow>([
    env.DB
      .prepare(
        `INSERT INTO messages (match_id, sender_id, client_id, body, media_type, media_base64)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE EXISTS (SELECT 1 FROM matches WHERE id = ?1)
           AND (SELECT COUNT(*) FROM messages
                WHERE sender_id = ?2 AND created_at > datetime('now', '-60 seconds')) < ${MESSAGES_PER_MINUTE}
           AND (?5 IS NULL OR (SELECT COUNT(*) FROM messages
                WHERE sender_id = ?2 AND media_type IS NOT NULL
                  AND created_at > datetime('now', '-24 hours')) < ${MEDIA_PER_DAY})
         ON CONFLICT (sender_id, client_id) DO NOTHING`,
      )
      .bind(matchId, user.id, clientId, body, mediaType, media),
    env.DB.prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE sender_id = ? AND client_id = ?`).bind(user.id, clientId),
  ]);
  const row = saved.results[0];
  if (!row) {
    await requireMatch(env.DB, matchId, user.id); // The other player may have unmatched just now.
    const recent = await env.DB
      .prepare(`SELECT COUNT(*) AS n FROM messages WHERE sender_id = ? AND created_at > datetime('now', '-60 seconds')`)
      .bind(user.id)
      .first<{ n: number }>();
    if (media !== null && (recent?.n ?? 0) < MESSAGES_PER_MINUTE) {
      throw new ApiError(429, `You sent ${MEDIA_PER_DAY} images in 24 hours.`, 'Send text now, or send the image tomorrow.');
    }
    throw new ApiError(429, `You sent ${MESSAGES_PER_MINUTE} messages in one minute.`, 'Wait one minute, then send again.');
  }
  return json(toMessage(row, user.id), 201);
};
