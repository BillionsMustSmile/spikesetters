// Aura: how well two players fit as a duo, from 0 to 100. The deck is sorted by it.
import { parseRank, RANKS } from './game';

export interface AuraInput {
  rank: string;
  peak_rank: string;
  main_agents: string[];
  server_region: string;
  role: string;
}

export interface Aura {
  score: number;
  /** What fits, strongest first. Shown on the card. */
  reasons: string[];
}

export const AURA_WEIGHTS = { region: 35, rank: 30, role: 20, agents: 10, peak: 5 } as const;

// Players in these regions can party together. Every other region pair cannot.
export const AMERICAS: readonly string[] = ['NA', 'LATAM', 'BR'];

// Entry pairs with information, smokes pair with site hold.
const ROLE_PARTNER: Record<string, string> = {
  Duelist: 'Initiator', Initiator: 'Duelist', Controller: 'Sentinel', Sentinel: 'Controller',
};

/** The rank used for skill. An Unranked player counts as their peak rank. */
export const skillRank = (player: Pick<AuraInput, 'rank' | 'peak_rank'>) =>
  player.rank === 'Unranked' ? player.peak_rank : player.rank;

function regionFit(a: string, b: string): number {
  if (a === b) return 1;
  return AMERICAS.includes(a) && AMERICAS.includes(b) ? 0.5 : 0;
}

/** Full marks within one division, then a straight fall to zero at nine divisions (three tiers). */
function rankFit(a: string, b: string): number {
  if (a === 'Unranked' || b === 'Unranked') return a === b ? 1 : 0.4; // No rank history, so no strong claim.
  const gap = Math.abs(RANKS.indexOf(a) - RANKS.indexOf(b));
  return gap <= 1 ? 1 : Math.max(0, 1 - (gap - 1) / 8);
}

function roleFit(a: string, b: string): number {
  if (ROLE_PARTNER[a] === b) return 1;
  if (a === 'Flex' || b === 'Flex') return 0.8;
  return a === b ? 0.2 : 0.7;
}

/** Only one of the two can lock a shared agent. */
function agentFit(a: string[], b: string[]): number {
  const smaller = Math.min(a.length, b.length);
  if (smaller === 0) return 0.5;
  return 1 - a.filter((agent) => b.includes(agent)).length / smaller;
}

export function aura(me: AuraInput, other: AuraInput): Aura {
  const myRank = skillRank(me);
  const theirRank = skillRank(other);
  const fit = {
    region: regionFit(me.server_region, other.server_region),
    rank: rankFit(myRank, theirRank),
    role: roleFit(me.role, other.role),
    agents: agentFit(me.main_agents, other.main_agents),
    peak: rankFit(me.peak_rank, other.peak_rank),
  };
  const total = (Object.keys(fit) as (keyof typeof fit)[]).reduce((sum, key) => sum + fit[key] * AURA_WEIGHTS[key], 0);

  const reasons: string[] = [];
  if (fit.region === 1) reasons.push('Same region');
  else if (fit.region > 0) reasons.push('Regions can party');
  if (myRank !== 'Unranked' && theirRank !== 'Unranked') {
    if (parseRank(myRank).tier === parseRank(theirRank).tier) reasons.push('Same rank tier');
    else if (fit.rank >= 0.7) reasons.push('Close rank');
  }
  if (fit.role >= 0.8) reasons.push('Roles fit');
  if (fit.agents === 1) reasons.push('No shared agents');
  return { score: Math.round(total), reasons };
}
