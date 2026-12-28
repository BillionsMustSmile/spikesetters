import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody, Match, Message } from '../../shared/api';
import { MEDIA_TYPES, MESSAGE_MAX } from '../../shared/chat';
import { api, RequestError, toErrorBody } from '../api';
import { formatDate, formatRecent } from '../format';
import { encodeMedia, MediaError } from '../media';
import { navigate } from '../router';
import { AuraTag, Portrait } from './player';
import { Button, CopyButton, Dialog, EmptyState, ErrorNotice, Link } from './primitives';

const POLL_MS = 3000;

const merge = (current: Message[], incoming: Message[]) =>
  incoming.length === 0
    ? current
    : [...new Map([...current, ...incoming].map((message) => [message.id, message])).values()].sort((a, b) => a.id - b.id);

interface Props {
  match: Match;
  /** Reloads the match list, for example after messages are read. */
  onRefresh: () => Promise<boolean>;
  onSignedOut: () => void;
}

/** Mount with key={match.id}, so each match starts with fresh state. */
export function Chat({ match, onRefresh, onSignedOut }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [unmatching, setUnmatching] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const heightBefore = useRef<number | null>(null); // Set while older messages load, to keep the view still.
  // The newest message received by polling. A message sent from here must not move it,
  // or an earlier message from the other player would be skipped and marked as read.
  const cursor = useRef(0);
  const confirmed = useRef(-1); // The newest message the server has marked as read.
  const heading = useRef<HTMLHeadingElement>(null);

  function fail(reason: unknown) {
    if (reason instanceof RequestError && reason.status === 401) onSignedOut();
    else if (reason instanceof RequestError && reason.status === 404) void onRefresh(); // Unmatched: the list drops it.
    else setError(toErrorBody(reason));
  }

  /** Opening the chat, and each message that arrives while it is open, counts as read. */
  async function markRead(id: number) {
    try {
      await api.markRead(match.id, id);
    } catch {
      return;
    }
    confirmed.current = Math.max(confirmed.current, id);
    void onRefresh();
  }

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let loaded = false;
    async function poll() {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try {
          const page = await api.messages(match.id, loaded ? { after: cursor.current } : {});
          if (stopped) return;
          if (!loaded) setHasOlder(page.has_more);
          loaded = true;
          cursor.current = Math.max(cursor.current, page.messages.at(-1)?.id ?? 0);
          if (cursor.current > confirmed.current) void markRead(cursor.current); // Repeats after a failure.
          setMessages((current) => merge(current ?? [], page.messages));
          setError(null);
        } catch (reason) {
          if (stopped) return;
          fail(reason);
        }
      }
      timer = setTimeout(poll, POLL_MS);
    }
    const onVisible = () => document.visibilityState === 'visible' && void poll();
    void poll();
    heading.current?.focus({ preventScroll: true }); // The row that opened the chat is hidden on phones.
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useLayoutEffect(() => {
    const element = log.current;
    if (!element) return;
    if (heightBefore.current !== null) {
      element.scrollTop += element.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (atBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    if (!messages?.length) return;
    setLoadingOlder(true);
    try {
      const page = await api.messages(match.id, { before: messages[0].id });
      heightBefore.current = log.current!.scrollHeight;
      setHasOlder(page.has_more);
      if (!page.has_more) log.current!.focus({ preventScroll: true }); // The button is about to disappear.
      setMessages((current) => merge(current ?? [], page.messages));
    } catch (reason) {
      fail(reason);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function unmatch() {
    setUnmatching(true);
    try {
      await api.unmatch(match.id);
      navigate('/matches', true);
      await onRefresh();
    } catch (reason) {
      setConfirming(false);
      setUnmatching(false);
      fail(reason);
    }
  }

  return (
    <section class="panel chat" aria-label={`Chat with ${match.display_name}`}>
      <header class="panel-header chat-header">
        <Link to="/matches" class="chat-back rux-body-2">Back</Link>
        <Portrait player={match} />
        <div class="chat-player">
          <h2 ref={heading} class="rux-heading-6" tabIndex={-1}>{match.display_name}</h2>
          <p class="rux-body-3 secondary">{match.rank} · {match.region} · {match.role}</p>
        </div>
        <AuraTag aura={match.aura} />
        <div class="chat-tools">
          <span class="code rux-body-2">{match.riot_id}</span>
          <CopyButton value={match.riot_id} label="Copy" variant="borderless" />
          <Button variant="borderless" onClick={() => setConfirming(true)}>Unmatch</Button>
        </div>
      </header>

      <div
        ref={log}
        class="chat-log"
        role="log"
        aria-label="Messages"
        tabIndex={0}
        onScroll={(event) => {
          const element = event.currentTarget;
          atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
        }}
      >
        {hasOlder && (
          <Button variant="borderless" class="load-older" busy={loadingOlder} onClick={loadOlder}>
            {loadingOlder ? 'Loading' : 'Load older messages'}
          </Button>
        )}
        {messages === null && !error && <p class="loading rux-body-2 secondary" role="status">Loading messages</p>}
        {messages?.length === 0 && (
          <EmptyState title="No messages yet">You matched on {formatDate(match.matched_at)}. Send the first message.</EmptyState>
        )}
        {messages?.map((message) => (
          <div key={message.id} class={`message ${message.mine ? 'is-mine' : ''}`}>
            <span class="sr-only">{message.mine ? 'You' : match.display_name}: </span>
            {message.media_url && (
              <a class="message-media" href={message.media_url} target="_blank" rel="noreferrer">
                <img src={message.media_url} loading="lazy" alt={`${message.media_type === 'image/gif' ? 'GIF' : 'Image'}. Open full size.`} />
              </a>
            )}
            {message.body && <p class="rux-body-2">{message.body}</p>}
            <time class="rux-body-3 secondary" dateTime={message.created_at}>{formatRecent(message.created_at)}</time>
          </div>
        ))}
      </div>

      {error && <ErrorNotice error={error} />}
      <Composer
        matchId={match.id}
        onFail={(reason) => { if (reason instanceof RequestError && [401, 404].includes(reason.status)) fail(reason); }}
        onSent={(message) => {
          atBottom.current = true;
          setMessages((current) => merge(current ?? [], [message]));
        }}
      />

      {confirming && (
        <Dialog
          title={`Unmatch ${match.display_name}?`}
          onClose={() => setConfirming(false)}
          actions={
            <>
              <Button onClick={() => setConfirming(false)}>Keep match</Button>
              <Button variant="primary" busy={unmatching} onClick={unmatch}>{unmatching ? 'Unmatching' : 'Unmatch'}</Button>
            </>
          }
        >
          <p>This deletes the chat for both of you. You cannot undo it.</p>
        </Dialog>
      )}
    </section>
  );
}

function Composer({ matchId, onSent, onFail }: {
  matchId: string;
  onSent: (message: Message) => void;
  onFail: (reason: unknown) => void;
}) {
  const [body, setBody] = useState('');
  const [media, setMedia] = useState<{ base64: string; dataUrl: string } | null>(null);
  const [state, setState] = useState<'idle' | 'encoding' | 'sending'>('idle');
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const clientId = useRef<string | null>(null); // Kept for a retry of the same draft, so it is stored once.

  function edited() {
    clientId.current = null;
    setError(null);
  }

  async function attach(file: File | null | undefined) {
    if (!file || state !== 'idle') return;
    setState('encoding');
    setMediaError(null);
    edited();
    try {
      setMedia(await encodeMedia(file));
    } catch (reason) {
      setMediaError(reason instanceof MediaError ? reason.message : 'This image cannot be read. Attach a different image.');
    } finally {
      setState('idle');
      if (picker.current) picker.current.value = ''; // Lets the same file be picked again.
    }
  }

  async function send() {
    if (state !== 'idle' || (!body.trim() && !media) || [...body].length > MESSAGE_MAX) return;
    setState('sending');
    setError(null);
    clientId.current ??= crypto.randomUUID();
    try {
      const message = await api.sendMessage({
        match_id: matchId, client_id: clientId.current, body, media_base64: media?.base64 ?? null,
      });
      clientId.current = null;
      setBody('');
      setMedia(null);
      setMediaError(null);
      onSent(message);
    } catch (reason) {
      setError(toErrorBody(reason));
      onFail(reason);
    } finally {
      setState('idle');
    }
  }

  const left = MESSAGE_MAX - [...body].length;
  return (
    <form class="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {error && <ErrorNotice error={error} />}
      {mediaError && <p class="field-error rux-body-2" role="alert">{mediaError}</p>}
      {media && (
        <div class="attachment">
          <img src={media.dataUrl} alt="Attached image" />
          <Button variant="borderless" onClick={(event) => {
            event.currentTarget.form!.querySelector<HTMLElement>('.add-image')!.focus(); // This button is about to disappear.
            edited();
            setMedia(null);
          }}>Remove image</Button>
        </div>
      )}
      <div class="composer-row">
        <input
          ref={picker}
          type="file"
          accept={MEDIA_TYPES.join(',')}
          hidden
          onChange={(event) => void attach(event.currentTarget.files?.[0])}
        />
        <Button class="add-image" busy={state !== 'idle'} onClick={() => picker.current!.click()}>{state === 'encoding' ? 'Reading' : 'Add image'}</Button>
        <textarea
          class="control"
          rows={1}
          value={body}
          maxLength={MESSAGE_MAX * 2}
          aria-label="Message"
          placeholder="Message"
          readOnly={state === 'sending'}
          onInput={(event) => { setBody(event.currentTarget.value); edited(); }}
          onKeyDown={(event) => {
            // Touch keyboards have no Shift+Enter, so Enter adds a line there.
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || matchMedia('(pointer: coarse)').matches) return;
            event.preventDefault();
            void send();
          }}
          onPaste={(event) => {
            const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith('image/'));
            if (!file) return;
            event.preventDefault();
            void attach(file);
          }}
        />
        <Button type="submit" variant="primary" busy={state !== 'idle'} locked={state === 'idle' && (left < 0 || (!body.trim() && !media))}>
          {state === 'sending' ? 'Sending' : 'Send'}
        </Button>
      </div>
      {left < 50 && (
        <p class={`rux-body-3 ${left < 0 ? 'field-error' : 'secondary'}`} role="status">
          {left < 0 ? `Remove ${-left} characters.` : `${left} characters left.`}
        </p>
      )}
    </form>
  );
}
