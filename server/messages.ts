import type { Message } from '../shared/api';
import type { MediaType } from '../shared/chat';
import { ApiError } from './http';

export interface MessageRow {
  id: number;
  sender_id: string;
  body: string;
  media_type: MediaType | null;
  created_at: string;
}

/** media_base64 is left out. It is up to 1.87 MB per row, and the browser loads it from media_url. */
export const MESSAGE_COLUMNS = `id, sender_id, body, media_type, strftime('%Y-%m-%dT%H:%M:%SZ', created_at) AS created_at`;

export const toMessage = (row: MessageRow, userId: string): Message => ({
  id: row.id,
  mine: row.sender_id === userId,
  body: row.body,
  media_type: row.media_type,
  media_url: row.media_type && `/api/messages/${row.id}/media`,
  created_at: row.created_at,
});

export const matchNotFound = () => new ApiError(404, 'This match no longer exists.', 'Select another match.');

export async function requireMatch(db: D1Database, matchId: unknown, userId: string): Promise<string> {
  const match =
    typeof matchId === 'string' &&
    (await db.prepare('SELECT id FROM matches WHERE id = ?1 AND ?2 IN (user_a_id, user_b_id)').bind(matchId, userId).first<{ id: string }>());
  if (!match) throw matchNotFound();
  return match.id;
}
