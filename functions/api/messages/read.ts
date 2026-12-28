import type { Handler } from '../../../server/env';
import { ApiError, json, readJson } from '../../../server/http';
import { requireMatch } from '../../../server/messages';
import { requireUser } from '../../../server/users';

/** Marks messages up to last_id as read. */
export const onRequestPost: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const { match_id, last_id } = await readJson(request);
  const matchId = await requireMatch(env.DB, match_id, user.id);
  if (!Number.isInteger(last_id) || (last_id as number) < 0) {
    throw new ApiError(400, 'The last_id is not valid.', 'Send the id of a message, or 0.');
  }
  await env.DB.prepare(
    `INSERT INTO match_reads (match_id, user_id, last_read_id) VALUES (?, ?, ?)
     ON CONFLICT (match_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
  )
    .bind(matchId, user.id, last_id)
    .run();
  return json({ read: true });
};
