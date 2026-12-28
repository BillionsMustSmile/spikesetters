import type { ApiErrorBody } from '../shared/api';

export class ApiError extends Error {
  readonly status: number;
  readonly body: ApiErrorBody;

  constructor(status: number, error: string, next_step: string, extra: Partial<ApiErrorBody> = {}) {
    super(error);
    this.status = status;
    this.body = { error, next_step, ...extra };
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const response = Response.json(data, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/** Also counts the bytes as they arrive, because Content-Length can be missing. */
export async function readText(request: Request, maxBytes: number): Promise<string> {
  const tooLarge = new ApiError(413, 'The request is too large.', 'Send less data.');
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw tooLarge;
  const chunks: string[] = [];
  const decoder = new TextDecoder();
  let bytes = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    bytes += chunk.byteLength;
    if (bytes <= maxBytes) chunks.push(decoder.decode(chunk, { stream: true }));
  }
  // The rest was read but not kept. Stopping early would reset the connection and hide this answer.
  if (bytes > maxBytes) throw tooLarge;
  chunks.push(decoder.decode());
  return chunks.join('');
}

export async function readJson(request: Request, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const text = await readText(request, maxBytes);
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Reported below.
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'The request body is not a JSON object.', 'Send a JSON object.');
  }
  return body as Record<string, unknown>;
}
