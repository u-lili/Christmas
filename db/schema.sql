CREATE TABLE IF NOT EXISTS christmas_messages (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  message text NOT NULL,
  password_hash text NOT NULL,
  type text NOT NULL,
  color text NOT NULL,
  thread_color text NOT NULL,
  x double precision NOT NULL CHECK (x BETWEEN 0 AND 1),
  y double precision NOT NULL CHECK (y BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS christmas_messages_x_y_idx ON christmas_messages (x, y);
CREATE INDEX IF NOT EXISTS christmas_messages_created_at_idx ON christmas_messages (created_at);

CREATE TABLE IF NOT EXISTS christmas_rate_limits (
  id text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS christmas_rate_limits_expires_at_idx ON christmas_rate_limits (expires_at);
