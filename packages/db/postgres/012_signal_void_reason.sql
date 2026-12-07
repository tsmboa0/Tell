-- Why a signal was voided (it stays on the ledger; voided signals are never graded or shown as calls).
ALTER TABLE signals ADD COLUMN IF NOT EXISTS void_reason text;
