-- Ejecuta esto una vez en Supabase → SQL Editor.
create table if not exists observaciones (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  motivo text,
  resumen text not null,
  cambios jsonb not null default '[]',
  objetos jsonb not null default '[]'
);
create index if not exists observaciones_creado_idx on observaciones (creado desc);
-- Solo el servidor (con la service key) puede leer y escribir.
alter table observaciones enable row level security;
