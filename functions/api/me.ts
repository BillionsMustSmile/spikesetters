import type { Handler } from '../../server/env';
import { json } from '../../server/http';
import { readMe, requireUser } from '../../server/users';

export const onRequestGet: Handler = async ({ env, data }) => json(await readMe(env, requireUser(data.user)));
