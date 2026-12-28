CREATE TABLE users (
  id TEXT PRIMARY KEY,
  riot_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  rank TEXT NOT NULL,
  peak_rank TEXT NOT NULL,
  main_agents TEXT NOT NULL, -- JSON array of agent names (max 3)
  server_region TEXT NOT NULL,
  role TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  battle_pass_active INTEGER NOT NULL DEFAULT 0, -- 0 = free, 1 = active
  battle_pass_expires_at TEXT, -- ISO-8601 UTC timestamp or NULL
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE swipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  swiper_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('pass', 'like')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(swiper_id, target_id)
);

CREATE INDEX idx_swipes_swiper_date ON swipes(swiper_id, created_at);

CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_a_id, user_b_id)
);
