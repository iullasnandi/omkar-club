-- Omkar Club: Card Request hardening
-- Run this in Supabase SQL Editor after the original Card Request schema has been created.
-- Printed is a terminal state: a member must not be able to create another request.

drop index if exists public.member_card_requests_one_active_per_member;

create unique index member_card_requests_one_active_per_member
on public.member_card_requests(member_id)
where status in ('pending', 'approved', 'printed');

-- The event trigger writes audit rows when request status changes.
-- SECURITY DEFINER lets the trigger write to the event table even though
-- authenticated clients are correctly denied direct INSERT access.
-- Keep the function owned by a trusted database role and pin its search_path.
alter function public.record_member_card_request_event()
security definer;

alter function public.record_member_card_request_event()
set search_path = public, pg_temp;
