CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL, -- chosen by the sender, so a retried send is stored once
  body TEXT NOT NULL DEFAULT '',
  media_type TEXT CHECK (media_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  media_base64 TEXT, -- Last on purpose: SQLite reads through every column before the one it needs. Rows hold at most 2,000,000 bytes.
  CHECK (body <> '' OR media_base64 IS NOT NULL),
  CHECK ((media_type IS NULL) = (media_base64 IS NULL)),
  UNIQUE (sender_id, client_id)
);
CREATE INDEX idx_messages_match ON messages(match_id, id);
CREATE INDEX idx_messages_sender_date ON messages(sender_id, created_at);
CREATE INDEX idx_messages_sender_media ON messages(sender_id, created_at) WHERE media_type IS NOT NULL;

-- One row per user and match once that user has opened the chat.
CREATE TABLE match_reads (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, user_id)
);
