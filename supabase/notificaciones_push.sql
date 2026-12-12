-- =========================================================
-- finanzas-py · Notificaciones push y avisos de crédito del banco
-- Ejecutar UNA VEZ en el SQL Editor de Supabase.
-- Es idempotente: se puede correr de nuevo sin romper nada.
--
-- 1) push_subscriptions: cada dispositivo (iPhone con la app agregada a
--    la pantalla de inicio) que activó las notificaciones.
-- 2) bank_notice_keys: la clave con la que el Google Apps Script del
--    Gmail avisa a la app que llegó un correo del banco. Se guarda solo
--    el hash: la clave en claro se muestra una única vez al generarla.
-- 3) bank_credit_notices: los créditos ya avisados. Sirve para no avisar
--    dos veces el mismo comprobante y como historial.
--
-- Ninguna toca fund_movements: el aviso es informativo, no registra
-- nada en el fondo.
-- =========================================================

-- ---------------------------------------------------------
-- 1) DISPOSITIVOS SUSCRITOS
--
-- auth_user_id guarda auth.uid() de quien activó, sin FK al esquema
-- auth (compartido con otras apps). endpoint es único: es la dirección
-- que el servicio de push de Apple le asigna a ese dispositivo.
-- ---------------------------------------------------------
create table if not exists finanzas_py.push_subscriptions (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references finanzas_py.accounts(id) on delete cascade,
  auth_user_id uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  dispositivo text,
  created_at timestamptz not null default now(),
  ultimo_envio_at timestamptz
);

create index if not exists idx_push_subscriptions_account
  on finanzas_py.push_subscriptions(account_id);

-- ---------------------------------------------------------
-- 2) CLAVE DEL SCRIPT DE GMAIL (una por cuenta)
-- ---------------------------------------------------------
create table if not exists finanzas_py.bank_notice_keys (
  account_id uuid primary key references finanzas_py.accounts(id) on delete cascade,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  ultimo_uso_at timestamptz
);

-- ---------------------------------------------------------
-- 3) CRÉDITOS AVISADOS
--
-- comprobante es el "N° Comprobante" del correo; si el banco no lo
-- trae, se usa el id del mensaje de Gmail. Uno solo por cuenta.
-- ---------------------------------------------------------
create table if not exists finanzas_py.bank_credit_notices (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references finanzas_py.accounts(id) on delete cascade,
  comprobante text not null,
  importe numeric(14,2),
  moneda text,
  fecha_hora timestamptz,
  enviado_por text,
  entidad_pagadora text,
  cuenta_credito text,
  comentario text,
  dispositivos_avisados integer not null default 0,
  created_at timestamptz not null default now(),
  unique (account_id, comprobante)
);

create index if not exists idx_bank_credit_notices_account
  on finanzas_py.bank_credit_notices(account_id, created_at desc);

-- ---------------------------------------------------------
-- 4) RLS: mismo patrón que el resto de las tablas de la cuenta.
-- El endpoint que recibe el aviso del script usa service role (no hay
-- sesión), así que filtra por account_id explícitamente.
-- ---------------------------------------------------------
alter table finanzas_py.push_subscriptions enable row level security;
alter table finanzas_py.bank_notice_keys enable row level security;
alter table finanzas_py.bank_credit_notices enable row level security;

drop policy if exists "crud push_subscriptions" on finanzas_py.push_subscriptions;
create policy "crud push_subscriptions" on finanzas_py.push_subscriptions
  for all using (account_id in (select finanzas_py.auth_account_ids()))
  with check (account_id in (select finanzas_py.auth_account_ids()));

drop policy if exists "crud bank_notice_keys" on finanzas_py.bank_notice_keys;
create policy "crud bank_notice_keys" on finanzas_py.bank_notice_keys
  for all using (account_id in (select finanzas_py.auth_account_ids()))
  with check (account_id in (select finanzas_py.auth_account_ids()));

drop policy if exists "crud bank_credit_notices" on finanzas_py.bank_credit_notices;
create policy "crud bank_credit_notices" on finanzas_py.bank_credit_notices
  for all using (account_id in (select finanzas_py.auth_account_ids()))
  with check (account_id in (select finanzas_py.auth_account_ids()));

-- ---------------------------------------------------------
-- 5) Permisos
-- ---------------------------------------------------------
grant all on finanzas_py.push_subscriptions to anon, authenticated, service_role;
grant all on finanzas_py.bank_notice_keys to anon, authenticated, service_role;
grant all on finanzas_py.bank_credit_notices to anon, authenticated, service_role;
