CREATE TABLE notices (
  id text PRIMARY KEY,
  token_hash text NOT NULL REFERENCES sessions (token_hash) ON DELETE CASCADE,
  path text NOT NULL,
  message text NOT NULL,
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notices_token_hash ON notices (token_hash);
