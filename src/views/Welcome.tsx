import { useEffect, useState } from 'preact/hooks';
import type { ApiErrorBody, Me } from '../../shared/api';
import { api, RequestError, toErrorBody } from '../api';
import { navigate } from '../router';
import { Button, ErrorNotice, Logo, Notice, Panel, TextField } from '../ui/primitives';
import { EMPTY_DRAFT, ProfileForm } from '../ui/ProfileForm';

/** Proof of a confirmed email address, kept for this tab so that a reload does not lose it. */
interface SignUp {
  email: string;
  token: string;
}
const SIGN_UP_KEY = 'sign-up';

function readSignUp(): SignUp | null {
  try {
    return JSON.parse(sessionStorage.getItem(SIGN_UP_KEY) ?? 'null') as SignUp | null;
  } catch {
    return null;
  }
}

/** Sign in by email or, with a confirmed new address, create a profile. */
export function WelcomeView({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [signUp, setSignUp] = useState(readSignUp);
  const [expired, setExpired] = useState(false);
  const forget = () => {
    sessionStorage.removeItem(SIGN_UP_KEY);
    setSignUp(null);
  };

  return (
    <>
      <header class="welcome">
        <h1 class="rux-heading-2"><Logo />SpikeSetters</h1>
        <p class="rux-body-1 secondary">Swipe on Valorant players to find a duo or a date.</p>
      </header>
      {signUp ? (
        <CreateProfile
          signUp={signUp}
          onCreated={(me) => { forget(); onSignedIn(me); }}
          onExpired={() => { forget(); setExpired(true); }}
          onCancel={forget}
        />
      ) : (
        <EmailForm expired={expired} />
      )}
      <p class="legal rux-body-3 secondary">Riot Games does not endorse or sponsor SpikeSetters.</p>
    </>
  );
}

function EmailForm({ expired }: { expired: boolean }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ email: string; testLink: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErrorBody | null>(null);

  async function send(event: Event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { test_link } = await api.sendSignInLink(email);
      setSent({ email: email.trim(), testLink: test_link });
    } catch (reason) {
      setError(toErrorBody(reason));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Panel title={sent.testLink ? 'Test mode' : 'Check your email'}>
        <div class="stack">
          {sent.testLink ? (
            <>
              <p class="rux-body-2">Test mode is on. No email is sent.</p>
              <a class="button button-primary" href={sent.testLink}>Open the sign-in link</a>
            </>
          ) : (
            <p class="rux-body-2">Open the link we sent to <strong>{sent.email}</strong>. The link expires in 1 hour.</p>
          )}
          <Button variant={sent.testLink ? 'borderless' : 'secondary'} onClick={() => setSent(null)}>Use another email</Button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Sign in or create a profile">
      <form class="sign-in" noValidate onSubmit={send}>
        <TextField label="Email" inputMode="email" autoComplete="email" autoCapitalize="none" spellcheck={false}
          value={email} onValue={(value) => { setEmail(value); setError(null); }} />
        <Button type="submit" variant="primary" busy={busy} disabled={!email.trim()}>{busy ? 'Sending' : 'Send link'}</Button>
        <p class="field-wide rux-body-3 secondary">We email you a link that signs you in. You do not need a password.</p>
        {expired && !error && <Notice status="caution" title="Your email confirmation expired.">Send a new link.</Notice>}
        {error && <ErrorNotice error={error} />}
      </form>
    </Panel>
  );
}

function CreateProfile({ signUp, onCreated, onExpired, onCancel }: {
  signUp: SignUp;
  onCreated: (me: Me) => void;
  onExpired: () => void;
  onCancel: () => void;
}) {
  const [adult, setAdult] = useState(false);
  return (
    <Panel title="Create a profile">
      <div class="signed-email rux-body-2">
        <span>Email: <strong>{signUp.email}</strong></span>
        <Button variant="borderless" onClick={onCancel}>Use another email</Button>
      </div>
      <ProfileForm
        initial={EMPTY_DRAFT}
        submitLabel="Create profile"
        busyLabel="Creating"
        onSubmit={async (profile) => {
          try {
            onCreated((await api.createProfile(profile, adult, signUp.token)).me);
          } catch (reason) {
            if (reason instanceof RequestError && reason.status === 401) onExpired();
            throw reason;
          }
        }}
        extraErrors={(): Record<string, string> => (adult ? {} : { age_confirmed: 'Confirm that you are 18 or older.' })}
        extra={(errors) => (
          <div class="field">
            <label class="checkbox rux-body-2">
              <input type="checkbox" checked={adult} aria-invalid={errors.age_confirmed && !adult ? true : undefined}
                onChange={(event) => setAdult(event.currentTarget.checked)} />
              I am 18 or older.
            </label>
            {errors.age_confirmed && !adult && <p class="field-error rux-body-3">{errors.age_confirmed}</p>}
          </div>
        )}
      />
    </Panel>
  );
}

/** The page behind the emailed link. It names the account and waits for a click, because mail scanners open links too. */
export function OpenLinkView({ token, currentEmail, onSignedIn, onNewAddress }: {
  token: string;
  /** The account this browser is signed in to. */
  currentEmail: string | undefined;
  onSignedIn: (me: Me) => void;
  onNewAddress: () => void;
}) {
  const [email, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const [spent, setSpent] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(toErrorBody(reason));
      setSpent(reason instanceof RequestError && reason.status === 401);
    }
    setBusy(false);
  }
  const preview = () => run(async () => setEmail((await api.previewLink(token)).email));
  const open = () =>
    run(async () => {
      const result = await api.signIn(token);
      if (result.me) return onSignedIn(result.me);
      sessionStorage.setItem(SIGN_UP_KEY, JSON.stringify({ email: result.email, token: result.sign_up_token } satisfies SignUp));
      onNewAddress();
    });
  useEffect(() => void preview(), []);

  return (
    <>
      <header class="welcome"><h1 class="rux-heading-2"><Logo />SpikeSetters</h1></header>
      <Panel title="Sign in">
        <div class="stack">
          {error && <ErrorNotice error={error} />}
          {spent ? (
            <Button variant="primary" onClick={() => navigate('/', true)}>Request a new link</Button>
          ) : email ? (
            <>
              <p class="rux-body-2">This link signs you in as <strong>{email}</strong>. Continue only if this is your address.</p>
              {currentEmail && currentEmail !== email && (
                <Notice status="caution" title={`You are signed in as ${currentEmail}.`}>Continuing signs you out of that account.</Notice>
              )}
              <Button variant="primary" busy={busy} onClick={open}>{busy ? 'Signing in' : 'Continue'}</Button>
            </>
          ) : error ? (
            <Button variant="primary" busy={busy} onClick={preview}>Try again</Button>
          ) : (
            <p class="rux-body-2">Checking the link</p>
          )}
        </div>
      </Panel>
    </>
  );
}
