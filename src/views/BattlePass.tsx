import { useEffect, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody, Me } from '../../shared/api';
import { SWIPE_LIMIT } from '../../shared/game';
import { api, toErrorBody } from '../api';
import { formatDate } from '../format';
import { Button, ErrorNotice, Link, Notice, Panel, StatusSymbol } from '../ui/primitives';

/** confirming: paid, waiting for the webhook. slow: still waiting after 30 seconds. */
export type CheckoutState = 'confirming' | 'slow' | 'cancelled' | null;

export function BattlePassView({ me, checkout, onCheckout, onActivated }: {
  me: Me;
  checkout: CheckoutState;
  onCheckout: (state: CheckoutState) => void;
  onActivated: (expiresAt: string | null) => void;
}) {
  const [busy, setBusy] = useState<'upgrade' | 'billing' | null>(null);
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const active = me.battle_pass_active;
  const paid = checkout === 'confirming' || checkout === 'slow';

  useEffect(() => {
    // The browser can restore this page from memory after Back, with the button still busy.
    const onShow = (event: PageTransitionEvent) => event.persisted && setBusy(null);
    addEventListener('pageshow', onShow);
    return () => removeEventListener('pageshow', onShow);
  }, []);

  async function open(kind: 'upgrade' | 'billing') {
    setBusy(kind);
    setError(null);
    onCheckout(null);
    try {
      let url: string | null;
      if (kind === 'billing') url = (await api.billing()).url;
      else {
        const result = await api.checkout();
        url = result.checkout_url;
        if (result.battle_pass_active) {
          onActivated(result.battle_pass_expires_at);
          heading.current?.focus({ preventScroll: true }); // The Upgrade button is about to disappear.
        }
      }
      if (url) {
        location.assign(url); // Stay busy while the browser leaves.
        return;
      }
    } catch (reason) {
      setError(toErrorBody(reason));
    }
    setBusy(null);
  }

  const manage = me.can_manage_billing && (
    <Button busy={busy !== null} onClick={() => open('billing')}>{busy === 'billing' ? 'Opening Stripe' : 'Manage billing'}</Button>
  );

  return (
    <>
      <h1 ref={heading} class="sr-only" tabIndex={-1}>Battle Pass</h1>
      <Panel
        title="Battle Pass"
        aside={<span class="panel-status rux-body-2"><StatusSymbol status={active ? 'normal' : 'off'} />{active ? 'Active' : 'Not active'}</span>}
      >
        <div class="stack">
          {active && (
            <>
              <p class="rux-heading-4">Unlimited swipes</p>
              {me.battle_pass_expires_at && <p class="rux-body-2 secondary">Active until {formatDate(me.battle_pass_expires_at)}.</p>}
              <div class="button-row"><Link to="/" button="primary">Swipe</Link>{manage}</div>
            </>
          )}
          {!active && paid && (
            <Notice status="caution" title={checkout === 'confirming' ? 'Payment received.' : 'Stripe has not confirmed the payment yet.'}
              action={checkout === 'slow' && <Button onClick={() => onCheckout('confirming')}>Check again</Button>}>
              {checkout === 'confirming' ? 'Wait while Stripe confirms it.' : 'Check again in a few minutes. Do not pay again.'}
            </Notice>
          )}
          {!active && !paid && (
            <>
              {checkout === 'cancelled' && <Notice status="off" title="Checkout was cancelled.">You were not charged.</Notice>}
              <p class="price"><span class="rux-heading-2">$5</span> <span class="rux-body-1 secondary">per month</span></p>
              <p class="rux-body-2">
                The Battle Pass gives you unlimited swipes. A free account has {SWIPE_LIMIT} swipes in 24 hours. You have {me.swipes_remaining} left.
              </p>
              {me.checkout_mode === 'unavailable' ? (
                <Notice status="off" title="Checkout is not available.">Try again later.</Notice>
              ) : (
                <>
                  <Button variant="primary" class="upgrade" busy={busy !== null} onClick={() => open('upgrade')}>
                    {busy !== 'upgrade' ? 'Upgrade for $5 per month' : me.checkout_mode === 'stripe' ? 'Opening Stripe' : 'Activating'}
                  </Button>
                  <p class="rux-body-3 secondary">
                    {me.checkout_mode === 'stripe'
                      ? 'You pay on Stripe. The Battle Pass renews each month until you cancel.'
                      : 'Test mode is on. No payment is taken.'}
                  </p>
                </>
              )}
              {manage}
            </>
          )}
          {error && <ErrorNotice error={error} />}
        </div>
      </Panel>
    </>
  );
}
