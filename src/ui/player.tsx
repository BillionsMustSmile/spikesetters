// Shared pieces that describe a player: rank mark, photo, facts and the profile card.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { DeckProfile } from '../../shared/api';
import type { Aura } from '../../shared/aura';
import { parseRank } from '../../shared/game';
import { Icon } from './primitives';

const tierClass = (rank: string) => `tier-${parseRank(rank).tier.toLowerCase()}`;

/** Original rank insignia: one chevron per division, colored by tier. */
export function RankMark({ rank }: { rank: string }) {
  const { tier, division } = parseRank(rank);
  const top = 24 - (division - 1) * 4;
  return (
    <svg class={`rank-mark ${tierClass(rank)}`} viewBox="0 0 48 48" aria-hidden="true">
      {tier === 'Radiant' ? (
        <path class="fill" d="M24 3l5 13.5L43 12l-7.5 12L43 36l-14-4.5L24 45l-5-13.5L5 36l7.5-12L5 12l14 4.5z" />
      ) : (
        <>
          <path class={tier === 'Unranked' ? 'dashed' : ''} d="M24 4l17 10v20L24 44 7 34V14z" />
          {Array.from({ length: division }, (_, i) => (
            <path key={i} class="chevron" d={`M15 ${top + i * 8}l9-6 9 6`} />
          ))}
        </>
      )}
    </svg>
  );
}

/** The photo when it loads, otherwise the rank mark. */
export function Portrait({ player }: { player: { avatar_url: string | null; rank: string } }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [player.avatar_url]);
  return (
    <div class={`portrait ${tierClass(player.rank)}`}>
      {player.avatar_url && !failed ? (
        <img src={player.avatar_url} alt="" draggable={false} referrerpolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <RankMark rank={player.rank} />
      )}
    </div>
  );
}

export const Fact = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <div class="fact">
    <dt class="rux-body-3 secondary">{label}</dt>
    <dd class="rux-body-2">{children}</dd>
  </div>
);

export const Rank = ({ rank }: { rank: string }) => (
  <span class="rank"><RankMark rank={rank} />{rank}</span>
);

/** How well a player fits the current user, out of 100. */
export const AuraTag = ({ aura }: { aura: Aura }) => (
  <span class="tag aura rux-body-2-bold">Aura {aura.score}<span class="sr-only"> out of 100</span></span>
);

export const ProfileCard = ({ player, focusable = false }: {
  player: Omit<DeckProfile, 'id' | 'aura'> & { aura?: Aura };
  /** Lets keyboard users scroll a card that is taller than its space. */
  focusable?: boolean;
}) => (
  <article class="profile-card" {...(focusable ? { tabIndex: 0, 'aria-label': player.display_name } : {})}>
    <div class="profile-hero">
      <Portrait player={player} />
      <div class="profile-name">
        <h2 class="rux-heading-3">{player.display_name || 'Your name'}</h2>
        {player.server_region && <span class="tag rux-body-2-bold"><span class="sr-only">Region </span>{player.server_region}</span>}
        {player.aura && <AuraTag aura={player.aura} />}
      </div>
    </div>
    {player.aura && player.aura.reasons.length > 0 && (
      <p class="reasons rux-body-3">{player.aura.reasons.join(' · ')}</p>
    )}
    <dl class="facts">
      <Fact label="Rank"><Rank rank={player.rank || 'Unranked'} /></Fact>
      <Fact label="Peak rank"><Rank rank={player.peak_rank || 'Unranked'} /></Fact>
      <Fact label="Role">{player.role || 'Not set'}</Fact>
      <Fact label="Riot ID"><span class="masked"><Icon name="lock" />Match to reveal</span></Fact>
      <div class="fact fact-wide">
        <dt class="rux-body-3 secondary">Main agents</dt>
        <dd class="tags">{player.main_agents.map((agent) => <span key={agent} class="tag rux-body-2">{agent}</span>)}</dd>
      </div>
    </dl>
    {player.bio && <p class="bio rux-body-2">{player.bio}</p>}
  </article>
);
