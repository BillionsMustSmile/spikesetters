import { sha256 } from '../../server/crypto';
import type { Handler } from '../../server/env';
import { ApiError, json } from '../../server/http';
import { readSessionToken } from '../../server/sessions';
import { findSessionUser } from '../../server/users';

/** Turns thrown errors into JSON, blocks cross-site writes and loads the signed-in user. */
export const onRequest: Handler = async (context) => {
  const { request, env, data } = context;
  try {
    const url = new URL(request.url);
    data.user = null;
    if (url.pathname !== '/api/battle-pass/webhook') {
      const origin = request.headers.get('Origin');
      if (request.method !== 'GET' && request.method !== 'HEAD' && origin && origin !== url.origin) {
        throw new ApiError(403, 'The request came from another site.', 'Open SpikeSetters directly, then try again.');
      }
      const token = readSessionToken(request);
      if (token) data.user = await findSessionUser(env.DB, await sha256(token));
    }
    return await context.next();
  } catch (error) {
    if (error instanceof ApiError) return json(error.body, error.status);
    console.error(error);
    return json({ error: 'The server failed to complete the request.', next_step: 'Wait one minute, then try again.' }, 500);
  }
};
