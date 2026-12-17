-- =========================================================
-- finanzas-py · Cuentas de rescate del fondo mutuo
-- Ejecutar UNA VEZ en el SQL Editor de Supabase.
-- Es idempotente: se puede correr de nuevo sin romper nada.
--
-- El administrador del fondo deja elegir a qué cuenta bancaria va cada
-- rescate. Cada método de pago apunta a la cuenta desde la que después
-- se paga, para que el dashboard sume por cuenta lo que hay que pedir en
-- cada rescate.
--
-- 1) rescue_accounts: las cuentas destino del rescate.
-- 2) payment_methods.rescue_account_id: a qué cuenta va la plata de
--    cada método. Se lee en vivo (no se congela en los gastos), igual
--    que el método y la categoría.
-- =========================================================

-- ---------------------------------------------------------
-- 1) CUENTAS DE RESCATE
-- ---------------------------------------------------------
create table if not exists finanzas_py.rescue_accounts (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references finanzas_py.accounts(id) on delete cascade,
  nombre text not null,
  banco text,
  numero_cuenta text,
  titular text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_rescue_accounts_account
  on finanzas_py.rescue_accounts(account_id);

-- ---------------------------------------------------------
-- 2) MÉTODO DE PAGO → CUENTA DE RESCATE
--
-- on delete set null: si algún día se borra una cuenta, sus métodos
-- quedan "sin cuenta asignada" en vez de romper.
-- ---------------------------------------------------------
alter table finanzas_py.payment_methods
  add column if not exists rescue_account_id uuid
  references finanzas_py.rescue_accounts(id) on delete set null;

create index if not exists idx_payment_methods_rescue_account
  on finanzas_py.payment_methods(rescue_account_id);

-- ---------------------------------------------------------
-- 3) RLS: mismo patrón que el resto de las tablas de la cuenta.
-- ---------------------------------------------------------
alter table finanzas_py.rescue_accounts enable row level security;

drop policy if exists "crud rescue_accounts" on finanzas_py.rescue_accounts;
create policy "crud rescue_accounts" on finanzas_py.rescue_accounts
  for all using (account_id in (select finanzas_py.auth_account_ids()))
  with check (account_id in (select finanzas_py.auth_account_ids()));

-- ---------------------------------------------------------
-- 4) Permisos
-- ---------------------------------------------------------
grant all on finanzas_py.rescue_accounts to anon, authenticated, service_role;
