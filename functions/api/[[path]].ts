import type { Handler } from '../../server/env';
import { ApiError } from '../../server/http';

/** Unknown paths and unsupported methods. Without this, Pages would answer with index.html. */
export const onRequest: Handler = () => {
  throw new ApiError(404, 'This API endpoint does not exist.', 'Check the path and the HTTP method.');
};
