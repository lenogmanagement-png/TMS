-- ODOS ⇄ TMS data relay through Lenog. Additive only.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS odos_contract_id varchar(64);
CREATE INDEX IF NOT EXISTS tasks_odos_contract_idx ON tasks (odos_contract_id);
-- The relay pages tasks by (updated_at, id).
CREATE INDEX IF NOT EXISTS tasks_updated_at_id_idx ON tasks (updated_at, id);

CREATE TABLE IF NOT EXISTS odos_contracts (
  id varchar(64) PRIMARY KEY,
  parent_contract_id varchar(64),
  data jsonb NOT NULL,
  odos_updated_at text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS odos_manpower (
  id varchar(64) PRIMARY KEY,
  contract_id varchar(64),
  data jsonb NOT NULL,
  odos_updated_at text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);
-- PDPA personal data: ciphertext only.
CREATE TABLE IF NOT EXISTS odos_manpower_personal (
  id varchar(64) PRIMARY KEY,
  encrypted_data text NOT NULL,
  odos_updated_at text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS odos_sync_state (
  resource varchar(64) PRIMARY KEY,
  high_water text,
  last_synced_at timestamptz,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
