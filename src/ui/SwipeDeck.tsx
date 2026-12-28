import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DeckProfile } from '../../shared/api';
import type { Direction } from '../api';
import { ProfileCard } from './player';
import { Button, Icon } from './primitives';

const FLY_MS = 240;
const RETURN_MS = 200;
const DRAG_START_PX = 8;
const FLICK_PX_PER_MS = 0.5;

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const place = (x: number) => `translate3d(${x}px, 0, 0) rotate(${x * 0.04}deg)`;

/** Animates transform and opacity only, which the compositor runs without layout. */
async function animate(element: HTMLElement, frames: Keyframe[], duration: number): Promise<Animation> {
  const animation = element.animate(frames, { duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' });
  // `finished` can stall in a background tab, so a timer backs it up.
  await Promise.race([animation.finished.catch(() => {}), new Promise((done) => setTimeout(done, duration + 100))]);
  return animation;
}

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  offset: number;
  x: number;
  active: boolean;
  frame: number;
  lastX: number;
  lastTime: number;
  velocity: number;
}

interface Props {
  cards: DeckProfile[];
  /** True when the user has no swipes left. */
  locked: boolean;
  /** Saves the swipe. A rejected promise returns the card to the deck. */
  onSwipe: (card: DeckProfile, direction: Direction) => Promise<void>;
  /** Called after the card has left the screen and the swipe is saved. */
  onSwiped: (card: DeckProfile) => void;
}

/** The active card, the card under it, and the Pass and Like buttons directly beneath. */
export function SwipeDeck({ cards, locked, onSwipe, onSwiped }: Props) {
  const card = cards[0];
  const cardRef = useRef<HTMLDivElement>(null);
  const stamps = { pass: useRef<HTMLSpanElement>(null), like: useRef<HTMLSpanElement>(null) };
  const drag = useRef<Drag | null>(null);
  const busy = useRef(false);
  const returning = useRef<Animation | null>(null);
  const [saving, setSaving] = useState(false);

  // Dragging writes styles straight to the element. Rendering on each pointer move would stutter.
  function paint(x: number) {
    const element = cardRef.current;
    if (!element) return;
    element.style.transform = x === 0 ? '' : place(x);
    const strength = Math.min(1, Math.abs(x) / 100);
    if (stamps.like.current) stamps.like.current.style.opacity = x > 0 ? String(strength) : '0';
    if (stamps.pass.current) stamps.pass.current.style.opacity = x < 0 ? String(strength) : '0';
  }

  async function returnCard(fromX: number) {
    const element = cardRef.current;
    if (!element) return;
    paint(0);
    if (reducedMotion()) {
      element.classList.remove('is-moving');
      return;
    }
    const animation = element.animate([{ transform: place(fromX) }, { transform: 'none' }], { duration: RETURN_MS, easing: 'ease-out' });
    returning.current = animation;
    await Promise.race([animation.finished.catch(() => {}), new Promise((done) => setTimeout(done, RETURN_MS + 100))]);
    if (returning.current === animation) {
      returning.current = null;
      if (!drag.current?.active) element.classList.remove('is-moving');
    }
  }

  async function swipe(direction: Direction, fromX = 0) {
    const element = cardRef.current;
    if (!card || !element || locked || busy.current) return;
    busy.current = true;
    cancelAnimationFrame(drag.current?.frame ?? 0);
    drag.current = null;
    returning.current?.cancel();

    const sign = direction === 'like' ? 1 : -1;
    const endX = sign * (window.innerWidth / 2 + element.offsetWidth);
    element.classList.add('is-moving');
    paint(fromX || sign);
    stamps[direction].current!.style.opacity = '1';
    const flight = animate(
      element,
      reducedMotion()
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: place(fromX), opacity: 1 }, { transform: place(endX), opacity: 0.4 }],
      reducedMotion() ? 120 : FLY_MS,
    );
    const save = onSwipe(card, direction);
    save.catch(() => {}); // Handled below, after the flight.
    const flown = await flight;
    setSaving(true); // Visible only when the server is slower than the animation.
    try {
      await save;
      onSwiped(card);
    } catch {
      flown.cancel();
      void returnCard(endX);
    } finally {
      setSaving(false);
      busy.current = false;
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || locked || busy.current) return;
    // A card caught while it slides back continues from where it is.
    const offset = returning.current ? new DOMMatrixReadOnly(getComputedStyle(cardRef.current!).transform).m41 : 0;
    drag.current = {
      pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, offset, x: offset, active: false, frame: 0,
      lastX: event.clientX, lastTime: event.timeStamp, velocity: 0,
    };
  }

  function onPointerMove(event: PointerEvent) {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    if (!(event.buttons & 1)) return endDrag(event, true); // The button was released outside the card.
    const moved = event.clientX - state.startX;
    if (!state.active) {
      if (Math.abs(moved) < DRAG_START_PX || Math.abs(moved) < Math.abs(event.clientY - state.startY)) return;
      state.active = true;
      cardRef.current!.setPointerCapture(event.pointerId);
      cardRef.current!.classList.add('is-moving', 'is-dragging');
      returning.current?.cancel();
      returning.current = null;
    }
    const elapsed = event.timeStamp - state.lastTime;
    if (elapsed > 0) state.velocity = (event.clientX - state.lastX) / elapsed;
    state.lastX = event.clientX;
    state.lastTime = event.timeStamp;
    state.x = state.offset + moved;
    // At most one write per frame, however fast the pointer reports.
    state.frame ||= requestAnimationFrame(() => {
      state.frame = 0;
      paint(state.x);
    });
  }

  function endDrag(event: PointerEvent, cancelled: boolean) {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(state.frame);
    cardRef.current?.classList.remove('is-dragging');
    if (!state.active) return;

    const paused = event.timeStamp - state.lastTime > 80;
    const velocity = paused ? 0 : state.velocity;
    const far = Math.abs(state.x) > Math.min(110, cardRef.current!.offsetWidth * 0.3);
    const flicked = Math.abs(velocity) > FLICK_PX_PER_MS && Math.sign(velocity) === Math.sign(state.x) && Math.abs(state.x) > 24;
    if (!cancelled && (far || flicked)) void swipe(state.x > 0 ? 'like' : 'pass', state.x);
    else void returnCard(state.x);
  }

  const swipeRef = useRef(swipe);
  swipeRef.current = swipe;
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = event.key === 'ArrowLeft' ? 'pass' : event.key === 'ArrowRight' ? 'like' : null;
      if (!direction || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if ((event.target as Element).closest?.('input, textarea') || document.querySelector('dialog[open]')) return;
      event.preventDefault(); // On a filter these keys would change its value. Up and Down still do.
      if (!event.repeat) void swipeRef.current(direction);
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <div class={`stage ${locked ? 'is-locked' : ''}`} aria-busy={saving}>
        {cards
          .slice(0, 2)
          .map((profile, index) => (
            <div
              key={profile.id}
              ref={index === 0 ? cardRef : undefined}
              class={`card-slot ${index === 0 ? 'is-active' : 'is-next'}`}
              data-player={profile.id}
              inert={index > 0}
              onPointerDown={index === 0 ? onPointerDown : undefined}
              onPointerMove={index === 0 ? onPointerMove : undefined}
              onPointerUp={index === 0 ? (event) => endDrag(event, false) : undefined}
              onPointerCancel={index === 0 ? (event) => endDrag(event, true) : undefined}
            >
              <ProfileCard player={profile} focusable={index === 0} />
              {index === 0 && (
                <>
                  <span ref={stamps.like} class="stamp stamp-like rux-heading-4" aria-hidden="true">Like</span>
                  <span ref={stamps.pass} class="stamp stamp-pass rux-heading-4" aria-hidden="true">Pass</span>
                </>
              )}
            </div>
          ))
          .reverse()}
      </div>
      <div class="swipe-buttons">
        <Button onClick={() => swipe('pass')} locked={locked} aria-keyshortcuts="ArrowLeft">
          <Icon name="pass" />Pass<kbd aria-hidden="true">←</kbd>
        </Button>
        <Button variant="primary" onClick={() => swipe('like')} locked={locked} aria-keyshortcuts="ArrowRight">
          <Icon name="like" />Like<kbd aria-hidden="true">→</kbd>
        </Button>
      </div>
      {saving && <p class="saving rux-body-3 secondary" role="status">Saving your swipe</p>}
    </>
  );
}
