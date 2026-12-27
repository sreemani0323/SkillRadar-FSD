-- Postings that were read and turned down, per rules version, so a daily run doesn't download them again.
alter table companies add column skipped jsonb not null default '{}';
