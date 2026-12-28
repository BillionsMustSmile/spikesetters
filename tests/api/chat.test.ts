import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { aura, AURA_WEIGHTS } from '../../shared/aura';
import { MEDIA_MAX_BYTES } from '../../shared/chat';
import { startApp } from './harness';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const base = { rank: 'Gold 1', peak_rank: 'Gold 1', main_agents: ['Jett'], server_region: 'EU', role: 'Duelist' };

describe('Aura', () => {
  test('is symmetric, spans 0 to 100, and names what fits', () => {
    expect(Object.values(AURA_WEIGHTS).reduce((a, b) => a + b)).toBe(100);
    const ideal = { ...base, main_agents: ['Sova'], role: 'Initiator' };
    expect(aura(base, ideal)).toEqual({ score: 100, reasons: ['Same region', 'Same rank tier', 'Roles fit', 'No shared agents'] });
    const poor = { rank: 'Radiant', peak_rank: 'Radiant', main_agents: ['Jett'], server_region: 'KR', role: 'Duelist' };
    expect(aura(base, poor)).toEqual({ score: 4, reasons: [] });
    expect(aura(poor, base)).toEqual(aura(base, poor));
  });
  test('falls as the rank gap grows and as regions separate', () => {
    const scores = ['Gold 1', 'Gold 3', 'Platinum 3', 'Diamond 3'].map((rank) => aura(base, { ...base, rank, peak_rank: rank }).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(4);
    const na = { ...base, server_region: 'NA' };
    expect(aura(na, { ...base, server_region: 'BR' }).score).toBeGreaterThan(aura(na, base).score);
  });
  test('an Unranked player is judged by peak rank', () => {
    expect(aura(base, { ...base, rank: 'Unranked' }).score).toBe(aura(base, base).score);
  });
});

describe('ranked deck and chat', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(() => app.stop());

  async function pair() {
    const a = await app.signUp();
    const b = await app.signUp();
    await a.swipe(b.id, 'like');
    const { body } = await b.swipe(a.id, 'like');
    return { a, b, matchId: body.match.id as string };
  }
  const send = (user: { call: Function }, match_id: string, patch: object = {}) =>
    user.call('POST', '/api/messages', { match_id, client_id: crypto.randomUUID(), body: 'Hi', ...patch });

  test('the deck is sorted by Aura', async () => {
    const me = await app.signUp({ server_region: 'EU', role: 'Duelist' });
    const best = await app.signUp({ server_region: 'EU', role: 'Initiator', main_agents: ['Sova'] });
    await app.signUp({ server_region: 'KR', rank: 'Radiant', peak_rank: 'Radiant' });
    const { profiles } = (await me.call('GET', '/api/deck?limit=50')).body;
    const scores = profiles.map((p: any) => p.aura.score);
    expect(profiles[0].id).toBe(best.id);
    expect(scores).toEqual([...scores].sort((x: number, y: number) => y - x));
    expect(profiles[0]).not.toHaveProperty('liked_me');
  });

  test('messages reach the other player, with unread counts and read state', async () => {
    const { a, b, matchId } = await pair();
    expect((await b.call('GET', '/api/matches')).body.matches[0]).toMatchObject({ is_new: true, unread: 0, last_message: null });
    const sent = await send(a, matchId, { body: '  Queue tonight?  ' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ mine: true, body: 'Queue tonight?', media_url: null });
    await send(a, matchId);

    const page = (await b.call('GET', `/api/messages?match_id=${matchId}`)).body;
    expect(page.messages.map((m: any) => [m.mine, m.body])).toEqual([[false, 'Queue tonight?'], [false, 'Hi']]);
    expect((await b.call('GET', '/api/matches')).body.matches[0]).toMatchObject({ unread: 2, last_message: { body: 'Hi', mine: false } });
    await b.call('POST', '/api/messages/read', { match_id: matchId, last_id: page.messages[1].id });
    expect((await b.call('GET', '/api/matches')).body.matches[0]).toMatchObject({ is_new: false, unread: 0 });
    expect((await b.call('GET', `/api/messages?match_id=${matchId}&after=${page.messages[0].id}`)).body.messages).toHaveLength(1);
  });

  test('pages through older messages', async () => {
    const { a, b, matchId } = await pair();
    const insert = app.db.prepare(`INSERT INTO messages (match_id, sender_id, client_id, body, created_at) VALUES (?, ?, ?, ?, datetime('now', '-1 hour'))`);
    await app.db.batch(Array.from({ length: 40 }, (_, i) => insert.bind(matchId, a.id, `client-${i}`, `m${i}`)));
    const latest = (await b.call('GET', `/api/messages?match_id=${matchId}`)).body;
    expect([latest.messages[0].body, latest.messages.at(-1).body, latest.has_more]).toEqual(['m10', 'm39', true]);
    const older = (await b.call('GET', `/api/messages?match_id=${matchId}&before=${latest.messages[0].id}`)).body;
    expect([older.messages[0].body, older.messages.at(-1).body, older.has_more]).toEqual(['m0', 'm9', false]);
  });

  test('a base64 GIF round-trips byte for byte, and outsiders cannot read it', async () => {
    const { a, b, matchId } = await pair();
    const sent = await send(a, matchId, { body: '', media_base64: GIF.toString('base64') });
    expect(sent.body).toMatchObject({ media_type: 'image/gif', body: '' });
    const media = (user: typeof a) => app.mf.dispatchFetch(`http://localhost${sent.body.media_url}`, { headers: { Cookie: user.cookie } });
    const ok = await media(b);
    expect(ok.headers.get('Content-Type')).toBe('image/gif');
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(GIF);

    const outsider = await app.signUp();
    expect((await media(outsider)).status).toBe(404);
    expect((await outsider.call('GET', `/api/messages?match_id=${matchId}`)).status).toBe(404);
    expect((await send(outsider, matchId)).status).toBe(404);
    expect((await outsider.call('DELETE', `/api/matches/${matchId}`)).status).toBe(404);
  });

  test('the largest allowed image fits in D1, and one byte more is rejected', async () => {
    const { a, matchId } = await pair();
    const file = (size: number) => Buffer.concat([GIF, Buffer.alloc(size - GIF.length, 7)]).toString('base64');
    expect((await send(a, matchId, { media_base64: file(MEDIA_MAX_BYTES), body: 'é'.repeat(500) })).status).toBe(201);
    expect((await send(a, matchId, { media_base64: file(MEDIA_MAX_BYTES + 1) })).status).toBe(413);
    expect((await send(a, matchId, { media_base64: file(3_000_000) })).status).toBe(413);
  });

  test('bad messages are rejected', async () => {
    const { a, matchId } = await pair();
    const status = async (patch: object) => (await send(a, matchId, patch)).status;
    expect(await status({ body: '   ' })).toBe(400);
    expect(await status({ body: 'x'.repeat(501) })).toBe(400);
    expect(await status({ client_id: '' })).toBe(400);
    expect(await status({ media_base64: 'not base64!' })).toBe(400);
    expect(await status({ media_base64: Buffer.from('<svg onload=alert(1)>').toString('base64') })).toBe(415);
  });

  test('a retried send is stored once, and message 31 in a minute gets 429', async () => {
    const { a, matchId } = await pair();
    const client_id = crypto.randomUUID();
    const first = await send(a, matchId, { client_id });
    expect((await send(a, matchId, { client_id })).body.id).toBe(first.body.id);
    const rest = await Promise.all(Array.from({ length: 35 }, () => send(a, matchId)));
    expect(rest.filter((r: any) => r.status === 201)).toHaveLength(29);
    expect(rest.filter((r: any) => r.status === 429)).toHaveLength(6);
  });

  test('image 31 in 24 hours gets 429, and text still works', async () => {
    const { a, matchId } = await pair();
    const insert = app.db.prepare(`INSERT INTO messages (match_id, sender_id, client_id, media_type, media_base64, created_at) VALUES (?, ?, ?, 'image/gif', 'R0lGODlh', datetime('now', '-1 hour'))`);
    await app.db.batch(Array.from({ length: 30 }, (_, i) => insert.bind(matchId, a.id, `image-${i}`)));
    const image = await send(a, matchId, { media_base64: GIF.toString('base64') });
    expect(image.status).toBe(429);
    expect(image.body.error).toContain('images');
    expect((await send(a, matchId)).status).toBe(201);
  });

  test('unmatching deletes the chat for both, and a repeated Like cannot restore it', async () => {
    const { a, b, matchId } = await pair();
    await send(a, matchId);
    expect((await b.call('DELETE', `/api/matches/${matchId}`)).status).toBe(200);
    expect((await a.call('GET', '/api/matches')).body.matches).toEqual([]);
    expect((await send(a, matchId)).status).toBe(404);
    expect((await app.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE match_id = ?').bind(matchId).first<{ n: number }>())?.n).toBe(0);
    expect((await a.swipe(b.id, 'like')).body.matched).toBe(false);
    const deck = (await a.call('GET', '/api/deck?limit=50')).body.profiles.map((p: any) => p.id);
    expect(deck).not.toContain(b.id);
  });
});
