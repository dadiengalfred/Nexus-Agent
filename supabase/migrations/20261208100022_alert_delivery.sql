-- Outbound delivery (Telegram) state per alert. The worker retries a failed send a few times;
-- the alert itself always stays in the dashboard feed regardless of delivery.
alter table public.alerts
  add column delivered_at timestamptz,
  add column delivery_attempts integer not null default 0,
  add column delivery_error text;

create index alerts_undelivered on public.alerts (id) where delivered_at is null;
