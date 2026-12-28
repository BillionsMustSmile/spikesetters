import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { ApiErrorBody } from '../../shared/api';
import { AGENTS_BY_ROLE, BIO_MAX, DISPLAY_NAME_MAX, MAX_AGENTS, PHOTO_HOSTS, RANKS, REGIONS, ROLES } from '../../shared/game';
import { parseProfile, type ProfileInput } from '../../shared/profile';
import { toErrorBody } from '../api';
import { ProfileCard } from './player';
import { Button, ErrorNotice, SelectField, TextArea, TextField } from './primitives';

export type Draft = Omit<ProfileInput, 'avatar_url'> & { avatar_url: string };

export const EMPTY_DRAFT: Draft = {
  riot_id: '', display_name: '', rank: '', peak_rank: '', main_agents: [], server_region: '', role: '', bio: '', avatar_url: '',
};

const RANKS_HIGH_FIRST = [...RANKS].reverse();

/** The profile fields with a live card preview. Used to create and to edit a profile. */
export function ProfileForm({ initial, submitLabel, busyLabel, onSubmit, onEdit, extra, extraErrors, footer }: {
  initial: Draft;
  submitLabel: string;
  busyLabel: string;
  onSubmit: (profile: ProfileInput) => Promise<void>;
  onEdit?: () => void;
  extra?: (errors: Record<string, string>) => ComponentChildren;
  /** Checks the `extra` fields. */
  extraErrors?: () => Record<string, string>;
  footer?: ComponentChildren;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<ApiErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const set = <K extends keyof Draft>(key: K) => (value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors(({ [key]: _, ...rest }) => rest);
    setFailure(null);
    onEdit?.();
  };

  function showErrors(next: Record<string, string>) {
    setErrors(next);
    setFailure({ error: 'The profile is not complete.', next_step: 'Correct the marked fields.' });
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  async function submit(event: Event) {
    event.preventDefault();
    if (busy) return;
    const { profile, errors: found } = parseProfile(draft);
    const all = { ...(found as Record<string, string>), ...extraErrors?.() };
    if (Object.keys(all).length > 0) return showErrors(all);
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit(profile);
    } catch (reason) {
      const body = toErrorBody(reason);
      if (body.fields) showErrors(body.fields);
      setFailure(body);
    } finally {
      setBusy(false);
    }
  }

  const toggleAgent = (agent: string) =>
    set('main_agents')(draft.main_agents.includes(agent) ? draft.main_agents.filter((item) => item !== agent) : [...draft.main_agents, agent]);
  const bioLength = [...draft.bio].length;

  return (
    <div class="profile-layout">
      <form ref={form} class="profile-form" noValidate onSubmit={submit}>
        <TextField label="Riot ID" hint="Hidden until you match." placeholder="Name#Tag" autoComplete="off" autoCapitalize="none" spellcheck={false}
          value={draft.riot_id} onValue={set('riot_id')} error={errors.riot_id} />
        <TextField label="Display name" hint="Shown on your card." maxLength={DISPLAY_NAME_MAX} autoComplete="nickname"
          value={draft.display_name} onValue={set('display_name')} error={errors.display_name} />
        <SelectField label="Rank" empty="Select" options={RANKS_HIGH_FIRST} value={draft.rank} onValue={set('rank')} error={errors.rank} />
        <SelectField label="Peak rank" empty="Select" options={RANKS_HIGH_FIRST} value={draft.peak_rank} onValue={set('peak_rank')} error={errors.peak_rank} />
        <SelectField label="Region" empty="Select" options={REGIONS} value={draft.server_region} onValue={set('server_region')} error={errors.server_region} />
        <SelectField label="Role" empty="Select" options={ROLES} value={draft.role} onValue={set('role')} error={errors.role} />

        <fieldset class="agents field-wide" aria-describedby="agents-help">
          <legend class="rux-body-2">Main agents</legend>
          <p id="agents-help" class={`rux-body-3 ${errors.main_agents ? 'field-error' : 'secondary'}`}>
            {errors.main_agents ?? `Select up to ${MAX_AGENTS}. ${draft.main_agents.length} selected.`}
          </p>
          {Object.entries(AGENTS_BY_ROLE).map(([role, agents]) => (
            <div key={role} class="agent-group" role="group" aria-label={role}>
              <span class="rux-body-3 secondary" aria-hidden="true">{role}</span>
              <div class="chips">
                {agents.map((agent) => {
                  const checked = draft.main_agents.includes(agent);
                  return (
                    <label key={agent} class="chip rux-body-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && draft.main_agents.length >= MAX_AGENTS}
                        aria-invalid={errors.main_agents ? true : undefined}
                        onChange={() => toggleAgent(agent)}
                      />
                      <span>{agent}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </fieldset>

        <div class="field-wide">
          <TextArea label="Bio" rows={3} hint={`${bioLength} of ${BIO_MAX} characters.`} value={draft.bio} onValue={set('bio')} error={errors.bio} />
        </div>
        <div class="field-wide">
          <TextField label="Photo link (optional)" hint={`Use a direct link from ${PHOTO_HOSTS.join(', ')}.`} inputMode="url" autoComplete="off"
            value={draft.avatar_url} onValue={set('avatar_url')} error={errors.avatar_url} />
        </div>
        {extra && <div class="field-wide">{extra(errors)}</div>}

        <div class="field-wide form-actions">
          {failure && <ErrorNotice error={failure} />}
          <Button type="submit" variant="primary" busy={busy}>{busy ? busyLabel : submitLabel}</Button>
          {footer}
        </div>
      </form>
      <aside class="profile-preview" aria-label="Card preview">
        <p class="rux-body-2 secondary">Card preview</p>
        <ProfileCard player={parseProfile(draft).errors.avatar_url ? { ...draft, avatar_url: null } : { ...draft, avatar_url: draft.avatar_url || null }} />
      </aside>
    </div>
  );
}
