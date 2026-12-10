-- The model's effort setting for the summary, sent as output_config.effort. Low effort keeps the reply
-- inside max_tokens; the first run on the default effort spent its whole budget before writing text.
ALTER TABLE summary_settings ADD COLUMN effort TEXT CHECK (effort IN ('low', 'medium', 'high'));
UPDATE summary_settings SET effort = 'low', max_tokens = 1500;
