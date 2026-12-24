CREATE TABLE tickets (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events (id),
  participant_id text REFERENCES users (id),
  buyer_email text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('storefront', 'partner')),
  code text NOT NULL UNIQUE,
  price_cents integer NOT NULL CHECK (price_cents > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  checked_in_at timestamptz
);

CREATE INDEX tickets_event_status ON tickets (event_id, status);
CREATE INDEX tickets_participant_id ON tickets (participant_id);

CREATE TABLE payments (
  ticket_id text PRIMARY KEY REFERENCES tickets (id),
  card_last4 text NOT NULL CHECK (card_last4 ~ '^[0-9]{4}$'),
  outcome text NOT NULL CHECK (outcome IN ('approved', 'declined')),
  respond_at timestamptz NOT NULL,
  processed_at timestamptz
);

CREATE INDEX payments_due ON payments (respond_at) WHERE processed_at IS NULL;
