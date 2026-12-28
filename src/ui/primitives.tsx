import type { ButtonHTMLAttributes, ComponentChildren, InputHTMLAttributes, TextareaHTMLAttributes } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody } from '../../shared/api';
import { navigate } from '../router';

/* Icons and status symbols */

const ICONS = {
  pass: 'M5 5l14 14M19 5L5 19',
  like: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
};

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

export type Status = 'normal' | 'caution' | 'critical' | 'off';

/** Astro pairs each status color with its own shape, so color is never the only signal. */
export const StatusSymbol = ({ status }: { status: Status }) => (
  <svg class={`status-symbol status-${status}`} viewBox="0 0 12 12" aria-hidden="true">
    {status === 'normal' && <circle cx="6" cy="6" r="5" />}
    {status === 'caution' && <rect x="1.5" y="1.5" width="9" height="9" />}
    {status === 'critical' && <path d="M6 1l5.5 10H.5z" />}
    {status === 'off' && <circle cx="6" cy="6" r="4" class="hollow" />}
  </svg>
);

/* Actions */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'borderless';
  busy?: boolean;
  /** Off for now. */
  locked?: boolean;
};

/** A busy or locked button ignores clicks but keeps keyboard focus, which `disabled` would drop. */
export function Button({ variant = 'secondary', busy = false, locked = false, class: className = '', onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      class={`button button-${variant} ${locked ? 'is-locked-off' : ''} ${className}`}
      aria-disabled={busy || locked || undefined}
      onClick={(event) => {
        if (busy || locked) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}

export const Link = ({ to, button, children, onClick, ...rest }: {
  to: string;
  button?: 'primary' | 'secondary';
  children: ComponentChildren;
  onClick?: () => void;
  'aria-current'?: 'page';
  class?: string;
  'data-match'?: string;
}) => (
  <a
    {...rest}
    href={to}
    class={button ? `button button-${button}` : rest.class}
    onClick={(event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onClick?.();
      navigate(to);
    }}
  >
    {children}
  </a>
);

export function CopyButton({ value, label, variant }: { value: string; label: string; variant?: ButtonProps['variant'] }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = () =>
    (navigator.clipboard?.writeText(value) ?? Promise.reject()).then(() => setState('copied'), () => setState('failed'));
  return (
    <Button variant={variant} onClick={copy} class="copy-button">
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Select and copy it' : label}</span>
    </Button>
  );
}

/* Containers */

export const Panel = ({ title, aside, children }: { title: string; aside?: ComponentChildren; children: ComponentChildren }) => (
  <section class="panel">
    <header class="panel-header">
      <h2 class="rux-heading-6">{title}</h2>
      {aside}
    </header>
    <div class="panel-body">{children}</div>
  </section>
);

/** What happened, what to do next and, when there is one, the button that does it. */
export const Notice = ({ status, title, children, action }: {
  status: Status;
  title: string;
  children?: ComponentChildren;
  action?: ComponentChildren;
}) => (
  <div class={`notice notice-${status}`} role={status === 'critical' ? 'alert' : 'status'}>
    <StatusSymbol status={status} />
    <div class="notice-text rux-body-2">
      <strong>{title}</strong> {children}
    </div>
    {action}
  </div>
);

export const ErrorNotice = ({ error, action }: { error: ApiErrorBody; action?: ComponentChildren }) => (
  <Notice status="critical" title={error.error} action={action}>
    {error.next_step}
  </Notice>
);

export const EmptyState = ({ title, children, action }: { title: string; children?: ComponentChildren; action?: ComponentChildren }) => (
  <div class="empty-state">
    <h2 class="rux-heading-5">{title}</h2>
    {children && <p class="rux-body-2 secondary">{children}</p>}
    {action}
  </div>
);

/** Decorative: the name always stands beside it. */
export const Logo = () => <img class="logo" src="/logo.svg" alt="" />;

/** Native modal dialog. The browser traps focus and closes on Escape. */
export function Dialog({ title, onClose, children, actions }: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  actions: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      if (before?.isConnected) before.focus({ preventScroll: true }); // The browser cannot do it once the dialog has left the page.
    };
  }, []);
  return (
    <dialog ref={ref} class="dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id={titleId} class="rux-heading-4 dialog-title">{title}</h2>
      <div class="dialog-body rux-body-2">{children}</div>
      <div class="dialog-actions">{actions}</div>
    </dialog>
  );
}

/* Form fields */

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
}

const describedBy = (id: string, { hint, error }: FieldProps) => (error || hint ? `${id}-help` : undefined);

const FieldFrame = ({ id, label, hint, error, children }: FieldProps & { id: string; children: ComponentChildren }) => (
  <div class="field">
    <label for={id} class="rux-body-2">{label}</label>
    {children}
    {(error || hint) && <p id={`${id}-help`} class={`rux-body-3 ${error ? 'field-error' : 'secondary'}`}>{error || hint}</p>}
  </div>
);

export function TextField({ label, hint, error, value, onValue, ...rest }: FieldProps & {
  value: string;
  onValue: (value: string) => void;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'placeholder' | 'maxLength' | 'autoComplete' | 'autoCapitalize' | 'spellcheck' | 'inputMode' | 'required'>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <input
        {...rest}
        id={id}
        class="control"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { label, hint, error })}
        onInput={(event) => onValue(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export function TextArea({ label, hint, error, value, onValue, ...rest }: FieldProps & {
  value: string;
  onValue: (value: string) => void;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'label'>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <textarea
        {...rest}
        id={id}
        class="control"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { label, hint, error })}
        onInput={(event) => onValue(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export function SelectField({ label, hint, error, value, onValue, options, empty }: FieldProps & {
  value: string;
  onValue: (value: string) => void;
  options: readonly string[];
  /** Label of the choice with no value. */
  empty: string;
}) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        class={`control ${value ? 'has-value' : ''}`}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { label, hint, error })}
        onChange={(event) => onValue(event.currentTarget.value)}
      >
        <option value="">{empty}</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </FieldFrame>
  );
}
