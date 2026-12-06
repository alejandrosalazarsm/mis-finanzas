-- =====================================================================
--  Mis Finanzas — estructura de la base de datos (Supabase / Postgres)
--  Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este
--  archivo → Run. Se puede ejecutar más de una vez sin problema.
-- =====================================================================

create table if not exists accounts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null check (kind in ('debito','credito')),
  initial_balance numeric not null default 0,
  credit_limit numeric,
  cut_day int,
  pay_day int,
  active boolean not null default true
);

create table if not exists category_groups (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null check (kind in ('ingreso','gasto')),
  class text not null default 'necesidad',
  sort int not null default 0
);

create table if not exists categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  group_id uuid references category_groups on delete set null,
  kind text not null check (kind in ('ingreso','gasto')),
  color text not null default '#64748b',
  active boolean not null default true
);

create table if not exists transactions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  concept text not null default '',
  type text not null check (type in ('ingreso','gasto','pago_tarjeta')),
  category_id uuid references categories on delete set null,
  account_id uuid not null references accounts on delete cascade,
  from_account_id uuid references accounts on delete set null,
  amount numeric not null check (amount >= 0),
  notes text not null default '',
  tags text[] not null default '{}',
  source text not null default 'manual',
  category_suggested boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_date on transactions (user_id, date);

create table if not exists merchant_rules (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pattern text not null,
  display_name text not null,
  category_id uuid references categories on delete set null,
  type text not null default 'gasto',
  account_id uuid references accounts on delete set null,
  uses int not null default 0
);

create table if not exists budgets (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  category_id uuid not null references categories on delete cascade,
  month text,
  amount numeric not null default 0
);

create table if not exists recurring (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  concept text not null,
  type text not null,
  category_id uuid references categories on delete set null,
  account_id uuid not null references accounts on delete cascade,
  from_account_id uuid references accounts on delete set null,
  amount numeric not null,
  day_of_month int not null default 1,
  active boolean not null default true,
  last_generated text
);

create table if not exists goals (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  target numeric not null default 0,
  saved numeric not null default 0,
  monthly_contribution numeric not null default 0,
  annual_rate numeric not null default 0,
  target_date date
);

create table if not exists import_profiles (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  mapping jsonb not null
);

-- Seguridad: cada persona solo puede ver y cambiar SUS propias filas.
do $$
declare t text;
begin
  foreach t in array array['accounts','category_groups','categories','transactions','merchant_rules','budgets','recurring','goals','import_profiles']
  loop
    -- Acceso para usuarios con sesión iniciada (nunca para visitantes anónimos)
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('revoke all on %I from anon', t);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo_dueno" on %I', t);
    execute format('create policy "solo_dueno" on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
