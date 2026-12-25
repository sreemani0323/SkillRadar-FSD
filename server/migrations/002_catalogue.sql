-- Search now runs in the browser over the catalogue, so nothing reads this column or its index.
-- The column stays, but optional, until no running version writes it: expand first, contract later.
alter table jobs alter column search drop not null;
drop index jobs_search;

-- A one-time code shown at sign-up, for getting back in without the password. Only its hash is kept.
alter table users add column recovery_hash text;
