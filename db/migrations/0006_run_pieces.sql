-- Run now can run selected pieces (market feed, value chain, market sizing, ...) so each can be tested alone.
-- Null means a run from before this change, which ran the market feed.
alter table agent_runs add column if not exists pieces text[];
