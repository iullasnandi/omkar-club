-- Membership card printed SMS idempotency log.
create table if not exists public.member_card_sms_logs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.member_card_requests(id) on delete cascade,
  member_id uuid not null references public.member_profiles(id) on delete cascade,
  phone text not null,
  status text not null check (status in ('sending', 'sent', 'failed')),
  provider_response text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.member_card_sms_logs enable row level security;
revoke all on public.member_card_sms_logs from anon, authenticated;
