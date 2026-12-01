begin;

-- The organizer becomes the owner's list of pending tasks, shortages to
-- restock and notes, each with an optional reminder time.
alter table public.organizer drop constraint organizer_kind_check;
alter table public.organizer add constraint organizer_kind_check
  check (kind in ('note','task','event','incident','shortage'));
alter table public.organizer add column remind_at timestamptz;
create index organizer_remind on public.organizer(remind_at) where remind_at is not null and status in ('pending','in_progress','waiting');

grant insert(remind_at), update(remind_at) on public.organizer to authenticated;

commit;
