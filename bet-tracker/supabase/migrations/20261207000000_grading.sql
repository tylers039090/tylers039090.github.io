-- Milestone 4 (grading): soccer 90-minute scores and auto-settle undo.

-- Soccer bets settle on 90 minutes + stoppage. ESPN's score includes extra time,
-- so the poller also stores the 90-minute score (same as the score elsewhere).
alter table games
  add column if not exists away_reg int,
  add column if not exists home_reg int,
  add column if not exists extra_time boolean not null default false;

-- Set when an auto-graded bet is reopened, so the poller doesn't grade it again.
alter table bets
  add column if not exists no_auto boolean not null default false;
