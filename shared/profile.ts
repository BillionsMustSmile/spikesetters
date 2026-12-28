import { AGENTS, BIO_MAX, DISPLAY_NAME_MAX, MAX_AGENTS, PHOTO_HOSTS, RANKS, REGIONS, ROLES } from './game';

export interface ProfileInput {
  riot_id: string;
  display_name: string;
  rank: string;
  peak_rank: string;
  main_agents: string[];
  server_region: string;
  role: string;
  bio: string;
  avatar_url: string | null;
}

export type ProfileErrors = Partial<Record<keyof ProfileInput, string>>;

const RIOT_ID = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,14}[\p{L}\p{N}]#[\p{L}\p{N}]{3,5}$/u;

const text = (value: unknown) => (typeof value === 'string' ? value.normalize('NFC').trim() : '');
const inList = (list: readonly string[], value: string) => list.includes(value);

/** Validates untrusted input. The form and the API share these rules and messages. */
export function parseProfile(raw: unknown): { profile: ProfileInput; errors: ProfileErrors } {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const profile: ProfileInput = {
    riot_id: text(input.riot_id).replace(/\s*#\s*/, '#'),
    display_name: text(input.display_name).replace(/\s+/g, ' '),
    rank: text(input.rank),
    peak_rank: text(input.peak_rank),
    main_agents: Array.isArray(input.main_agents) ? [...new Set(input.main_agents.map(text))] : [],
    server_region: text(input.server_region),
    role: text(input.role),
    bio: text(input.bio),
    avatar_url: text(input.avatar_url) || null,
  };

  const errors: ProfileErrors = {};
  if (!RIOT_ID.test(profile.riot_id)) errors.riot_id = 'Enter your Riot ID as Name#Tag.';

  const nameLength = [...profile.display_name].length;
  if (nameLength < 2 || nameLength > DISPLAY_NAME_MAX) {
    errors.display_name = `Enter 2 to ${DISPLAY_NAME_MAX} characters.`;
  } else if (profile.display_name.includes('#')) {
    // A Riot ID used as the display name would be public before a Match.
    errors.display_name = 'Remove the # character.';
  }

  if (!inList(RANKS, profile.rank)) errors.rank = 'Select your rank.';
  if (!inList(RANKS, profile.peak_rank)) errors.peak_rank = 'Select your peak rank.';
  else if (!errors.rank && RANKS.indexOf(profile.peak_rank) < RANKS.indexOf(profile.rank)) {
    errors.peak_rank = 'Select a peak rank at or above your rank.';
  }

  const { main_agents: agents } = profile;
  if (agents.length < 1 || agents.length > MAX_AGENTS || !agents.every((agent) => inList(AGENTS, agent))) {
    errors.main_agents = `Select 1 to ${MAX_AGENTS} agents.`;
  }
  if (!inList(REGIONS, profile.server_region)) errors.server_region = 'Select your region.';
  if (!inList(ROLES, profile.role)) errors.role = 'Select your role.';
  if ([...profile.bio].length > BIO_MAX) errors.bio = `Shorten your bio to ${BIO_MAX} characters.`;

  if (profile.avatar_url) {
    let url: URL | null = null;
    try {
      url = new URL(profile.avatar_url);
    } catch {
      // Reported below.
    }
    if (url?.protocol === 'https:' && inList(PHOTO_HOSTS, url.host) && url.href.length <= 300) profile.avatar_url = url.href;
    else errors.avatar_url = `Enter an https link from ${PHOTO_HOSTS.join(', ')}.`;
  }
  return { profile, errors };
}
