import type { Match } from '../../../shared/api';
import { aura } from '../../../shared/aura';
import type { Handler } from '../../../server/env';
import { json } from '../../../server/http';
import { parseAgents, requireUser } from '../../../server/users';

type Row = Omit<Match, 'main_agents' | 'aura' | 'is_new' | 'last_message'> & {
  main_agents: string;
  is_new: number;
  last_body: string | null;
  last_media: number | null;
  last_mine: number | null;
  last_at: string | null;
};

/** Matches with the latest activity first. */
export const onRequestGet: Handler = async ({ env, data }) => {
  const user = requireUser(data.user);
  const { results } = await env.DB.prepare(
    `SELECT m.id, u.id AS user_id, u.riot_id, u.display_name, u.rank, u.peak_rank, u.role,
            u.server_region AS region, u.main_agents, u.avatar_url,
            strftime('%Y-%m-%dT%H:%M:%SZ', m.created_at) AS matched_at,
            r.match_id IS NULL AS is_new,
            (SELECT COUNT(*) FROM messages n
             WHERE n.match_id = m.id AND n.sender_id <> ?1 AND n.id > COALESCE(r.last_read_id, 0)) AS unread,
            l.body AS last_body, l.media_type IS NOT NULL AS last_media, l.sender_id = ?1 AS last_mine,
            strftime('%Y-%m-%dT%H:%M:%SZ', l.created_at) AS last_at
     FROM matches m
     JOIN users u ON u.id = CASE WHEN m.user_a_id = ?1 THEN m.user_b_id ELSE m.user_a_id END
     LEFT JOIN match_reads r ON r.match_id = m.id AND r.user_id = ?1
     LEFT JOIN messages l ON l.id = (SELECT MAX(id) FROM messages WHERE match_id = m.id)
     WHERE m.user_a_id = ?1 OR m.user_b_id = ?1
     ORDER BY COALESCE(l.created_at, m.created_at) DESC, m.id`,
  )
    .bind(user.id)
    .all<Row>();

  const me = { ...user, main_agents: parseAgents(user.main_agents) };
  const matches: Match[] = results.map(({ last_body, last_media, last_mine, last_at, ...row }) => {
    const main_agents = parseAgents(row.main_agents);
    return {
      ...row,
      main_agents,
      is_new: row.is_new === 1,
      aura: aura(me, { ...row, main_agents, server_region: row.region }),
      last_message: last_at ? { body: last_body ?? '', has_media: last_media === 1, mine: last_mine === 1, created_at: last_at } : null,
    };
  });
  return json({ matches });
};
