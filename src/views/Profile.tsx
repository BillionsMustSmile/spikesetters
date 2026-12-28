import { useState } from 'preact/hooks';
import type { ApiErrorBody, Me } from '../../shared/api';
import { api, RequestError, toErrorBody } from '../api';
import { Button, ErrorNotice, Notice, Panel } from '../ui/primitives';
import { ProfileForm } from '../ui/ProfileForm';

export function ProfileView({ me, onSaved, onSignedOut }: {
  me: Me;
  onSaved: (me: Me) => void;
  onSignedOut: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<'here' | 'everywhere' | null>(null);
  const [error, setError] = useState<ApiErrorBody | null>(null);

  async function signOut(where: 'here' | 'everywhere') {
    setBusy(where);
    setError(null);
    try {
      await api.signOut(where === 'everywhere');
      onSignedOut();
    } catch (reason) {
      setError(toErrorBody(reason));
      setBusy(null);
    }
  }

  return (
    <>
      <h1 class="sr-only">Profile</h1>
      <Panel title="Your profile">
        <ProfileForm
          initial={{ ...me, avatar_url: me.avatar_url ?? '' }}
          submitLabel="Save profile"
          busyLabel="Saving"
          onEdit={() => setSaved(false)}
          onSubmit={async (profile) => {
            try {
              onSaved(await api.updateProfile(profile));
              setSaved(true);
            } catch (reason) {
              if (reason instanceof RequestError && reason.status === 401) onSignedOut();
              throw reason;
            }
          }}
          footer={saved && <Notice status="normal" title="Profile saved.">Other players see the new card now.</Notice>}
        />
      </Panel>
      <Panel title="Sign-in">
        <div class="stack">
          <p class="rux-body-2">You sign in with <strong>{me.email}</strong>.</p>
          {error && <ErrorNotice error={error} />}
          <div class="button-row">
            <Button busy={busy !== null} onClick={() => signOut('here')}>{busy === 'here' ? 'Signing out' : 'Sign out'}</Button>
            <Button variant="borderless" busy={busy !== null} onClick={() => signOut('everywhere')}>
              {busy === 'everywhere' ? 'Signing out' : 'Sign out on all devices'}
            </Button>
          </div>
        </div>
      </Panel>
    </>
  );
}
