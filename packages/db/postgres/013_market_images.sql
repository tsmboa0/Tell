-- Images and labels from the venues: the market's own image (Polymarket: per outcome, e.g. a candidate's photo),
-- its event's image and title, and the outcome's short label ("Jon Ossoff").
ALTER TABLE markets ADD COLUMN IF NOT EXISTS image text;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS event_image text;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS event_title text;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS outcome_label text;
