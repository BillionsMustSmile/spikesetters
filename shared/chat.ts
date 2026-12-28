export const MESSAGE_MAX = 500;
export const MESSAGES_PER_MINUTE = 30;
export const MEDIA_PER_DAY = 30;
/** Images are refused above this size, so text, swipes and sign-in keep working. D1 stops all writes at 10 GB. */
export const DATABASE_MEDIA_CAP_BYTES = 8_000_000_000;
export const MESSAGE_PAGE = 30;

/** 1.4 MB becomes 1.87 MB as base64, which fits the 2 MB row limit of D1. */
export const MEDIA_MAX_BYTES = 1_400_000;
export const MEDIA_MAX_LABEL = '1.4 MB';
export const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

// The first bytes of each type, as base64. Three bytes map to exactly four characters.
const SIGNATURES: [MediaType, RegExp][] = [
  ['image/png', /^iVBORw0KGgo/],
  ['image/jpeg', /^\/9j\//],
  ['image/gif', /^R0lGODdh|^R0lGODlh/],
  ['image/webp', /^UklGR.{6}XRUJQ/], // "RIFF", 4 length bytes, "WEBP"
];

/** Reads the type from the content. The type a sender claims is not trusted. */
export const sniffMediaType = (base64: string): MediaType | null =>
  SIGNATURES.find(([, signature]) => signature.test(base64))?.[0] ?? null;

export const base64Bytes = (base64: string) =>
  (base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
