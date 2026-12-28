// JSON shapes returned by /api/*.

import type { Aura } from './aura';
import type { MediaType } from './chat';
import type { ProfileInput } from './profile';

export interface ApiErrorBody {
  error: string;
  next_step: string;
  reset_at?: string | null;
  fields?: Record<string, string>;
}

/** Swipe allowance. swipes_remaining is null while the Battle Pass is active. */
export interface Allowance {
  battle_pass_active: boolean;
  battle_pass_expires_at: string | null;
  swipes_used_24h: number;
  swipes_remaining: number | null;
  reset_at: string | null;
}

export type CheckoutMode = 'stripe' | 'stub' | 'unavailable';

export interface Me extends ProfileInput, Allowance {
  id: string;
  email: string;
  checkout_mode: CheckoutMode;
  can_manage_billing: boolean;
}

/** A deck profile never carries riot_id. */
export interface DeckProfile extends Omit<ProfileInput, 'riot_id'> {
  id: string;
  aura: Aura;
}

export interface Match {
  id: string;
  user_id: string;
  riot_id: string;
  display_name: string;
  rank: string;
  peak_rank: string;
  role: string;
  region: string;
  main_agents: string[];
  avatar_url: string | null;
  matched_at: string;
  aura: Aura;
  /** True until the current user opens the chat. */
  is_new: boolean;
  unread: number;
  last_message: { body: string; has_media: boolean; mine: boolean; created_at: string } | null;
}

export interface Message {
  id: number;
  mine: boolean;
  body: string;
  media_type: MediaType | null;
  media_url: string | null;
  created_at: string;
}

export interface MessagePage {
  /** Oldest first. */
  messages: Message[];
  has_more: boolean;
}

export interface NewMessage {
  match_id: string;
  client_id: string;
  body: string;
  media_base64: string | null;
}

export interface SwipeResult extends Allowance {
  matched: boolean;
  match: { id: string; riot_id: string; display_name: string } | null;
}

/** Answer to a request for a sign-in link. */
export interface SignInLinkResult {
  sent: boolean;
  /** Only in local stub mode, where no email is sent. */
  test_link: string | null;
}

/** Who a sign-in link belongs to, read without using it. */
export interface LinkPreview {
  email: string;
}

/** Answer to an opened sign-in link. A new address gets a sign-up token instead of a session. */
export type SignInResult = { me: Me } | { me: null; email: string; sign_up_token: string };

export interface CheckoutResult {
  battle_pass_active: boolean;
  battle_pass_expires_at: string | null;
  checkout_url: string | null;
}
