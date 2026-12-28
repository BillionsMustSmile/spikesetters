// Game vocabulary and limits used by both the API and the UI.

export const REGIONS = ['NA', 'EU', 'AP', 'KR', 'LATAM', 'BR'] as const;
export const ROLES = ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex'] as const;

export const TIERS = [
  'Unranked', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant',
] as const;
export type Tier = (typeof TIERS)[number];

/** Every rank, lowest first. Unranked and Radiant have no divisions. */
export const RANKS: readonly string[] = TIERS.flatMap((tier) =>
  tier === 'Unranked' || tier === 'Radiant' ? [tier] : [1, 2, 3].map((n) => `${tier} ${n}`),
);

export const AGENTS_BY_ROLE: Record<string, readonly string[]> = {
  Duelist: ['Hush', 'Iso', 'Jett', 'Neon', 'Phoenix', 'Raze', 'Reyna', 'Waylay', 'Yoru'],
  Initiator: ['Breach', 'Fade', 'Gekko', 'KAY/O', 'Skye', 'Sova', 'Tejo'],
  Controller: ['Astra', 'Brimstone', 'Clove', 'Harbor', 'Miks', 'Omen', 'Viper'],
  Sentinel: ['Chamber', 'Cypher', 'Deadlock', 'Killjoy', 'Sage', 'Veto', 'Vyse'],
};
export const AGENTS: readonly string[] = Object.values(AGENTS_BY_ROLE).flat();

export const MAX_AGENTS = 3;
export const BIO_MAX = 160;
export const DISPLAY_NAME_MAX = 20;
export const SWIPE_LIMIT = 20;
export const DECK_LIMIT_MAX = 50;

/** Photos load only from these hosts. Any other host could log the IP address of each viewer. */
export const PHOTO_HOSTS = ['i.imgur.com', 'i.ibb.co', 'i.postimg.cc'] as const;

export function parseRank(rank: string): { tier: Tier; division: number } {
  const [tier, division] = rank.split(' ');
  return { tier: (TIERS as readonly string[]).includes(tier) ? (tier as Tier) : 'Unranked', division: Number(division) || 0 };
}
