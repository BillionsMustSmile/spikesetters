-- Email sign-in. 0001 has no credentials, so they live here instead of in users.
CREATE TABLE accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,     -- lower case, confirmed by opening a sign-in link
  age_confirmed_at TEXT NOT NULL, -- when the user confirmed they are 18 or older
  stripe_customer_id TEXT,        -- set after the first payment, used to open billing
  checkout_session_id TEXT        -- the last Stripe checkout, checked before a new one starts
);

-- A sign-in token is emailed as a link. Opening it gives a session or, for a new address, a sign-up token.
CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY, -- SHA-256 hex
  email TEXT NOT NULL,
  inbox TEXT NOT NULL,         -- the email without its +tag, so name+1@ and name+2@ share one limit
  purpose TEXT NOT NULL CHECK (purpose IN ('sign-in', 'sign-up')),
  ip_hash TEXT,                -- limits how many emails one address can trigger
  expires_at TEXT NOT NULL,    -- same format as datetime('now')
  used_at TEXT,
  failed_at TEXT,              -- the email service failed, so this row counts only against the IP address
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_email_tokens_inbox ON email_tokens(inbox, created_at);
CREATE INDEX idx_email_tokens_ip ON email_tokens(ip_hash, created_at);
CREATE INDEX idx_email_tokens_created ON email_tokens(created_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, -- SHA-256 hex of the session cookie
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- Riot IDs are case-insensitive. 0001 only makes the exact spelling unique.
CREATE UNIQUE INDEX idx_users_riot_id_nocase ON users(riot_id COLLATE NOCASE);
CREATE INDEX idx_matches_user_b ON matches(user_b_id);

-- Lets the deck read the nearest ranks in a region without scanning every user.
-- The expression must equal RANK_INDEX in functions/api/deck.ts. A test checks that the index is used.
CREATE INDEX idx_users_region_rank ON users(server_region, (
  CASE (CASE rank WHEN 'Unranked' THEN peak_rank ELSE rank END)
    WHEN 'Unranked' THEN 0
    WHEN 'Iron 1' THEN 1
    WHEN 'Iron 2' THEN 2
    WHEN 'Iron 3' THEN 3
    WHEN 'Bronze 1' THEN 4
    WHEN 'Bronze 2' THEN 5
    WHEN 'Bronze 3' THEN 6
    WHEN 'Silver 1' THEN 7
    WHEN 'Silver 2' THEN 8
    WHEN 'Silver 3' THEN 9
    WHEN 'Gold 1' THEN 10
    WHEN 'Gold 2' THEN 11
    WHEN 'Gold 3' THEN 12
    WHEN 'Platinum 1' THEN 13
    WHEN 'Platinum 2' THEN 14
    WHEN 'Platinum 3' THEN 15
    WHEN 'Diamond 1' THEN 16
    WHEN 'Diamond 2' THEN 17
    WHEN 'Diamond 3' THEN 18
    WHEN 'Ascendant 1' THEN 19
    WHEN 'Ascendant 2' THEN 20
    WHEN 'Ascendant 3' THEN 21
    WHEN 'Immortal 1' THEN 22
    WHEN 'Immortal 2' THEN 23
    WHEN 'Immortal 3' THEN 24
    WHEN 'Radiant' THEN 25
    ELSE 0 END
));
