-- Create a dedicated public-read bucket. No anonymous INSERT/UPDATE/DELETE
-- policies. Only the Edge Function service role publishes the public object.
insert into storage.buckets (id, name, public)
values ('exchange-public', 'exchange-public', true)
on conflict (id) do nothing;
