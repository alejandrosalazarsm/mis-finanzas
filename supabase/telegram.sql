-- =====================================================================
--  Mis Finanzas: tablas del bot de Telegram
--  Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este
--  archivo → Run. Se puede ejecutar más de una vez sin problema.
-- =====================================================================

-- Qué cuenta de Telegram está conectada a qué usuario de la app.
-- La app genera un código temporal; el bot lo canjea y guarda el chat.
create table if not exists telegram_links (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  link_code text,
  code_expires timestamptz,
  chat_id bigint unique,
  linked_at timestamptz
);
grant select, insert, update, delete on telegram_links to authenticated;
revoke all on telegram_links from anon;
alter table telegram_links enable row level security;
drop policy if exists "solo_dueno" on telegram_links;
create policy "solo_dueno" on telegram_links for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Estado de la conversación con el bot (en qué pregunta va). Solo lo usa el bot.
create table if not exists telegram_sessions (
  chat_id bigint primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
revoke all on telegram_sessions from anon, authenticated;
alter table telegram_sessions enable row level security;

-- El bot trabaja con la llave de servicio (service_role): necesita acceso a estas tablas.
do $$
declare t text;
begin
  foreach t in array array['accounts','category_groups','categories','transactions','merchant_rules','telegram_links','telegram_sessions']
  loop
    execute format('grant select, insert, update, delete on %I to service_role', t);
  end loop;
end $$;
