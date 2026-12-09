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

-- Objetos que le has enseñado: sus "huellas" (MobileNet) y el texto que llevan.
create table if not exists aprendidos (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  ejemplos jsonb not null default '[]',
  texto text,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table aprendidos enable row level security;

-- Cosas nuevas que la cámara ha visto y no sabe qué son (recorte pequeño + huella).
create table if not exists desconocidos (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  ubicacion text,
  recorte text,
  embedding jsonb,
  sugerencia text,
  estado text not null default 'pendiente',
  nombre text
);
create index if not exists desconocidos_estado_idx on desconocidos (estado, creado desc);
alter table desconocidos enable row level security;

-- Con Gemini: descripción y foto de tus objetos, preguntas con texto y recuadro, y las últimas fotos.
alter table aprendidos add column if not exists descripcion text;
alter table aprendidos add column if not exists foto text;
alter table desconocidos add column if not exists pregunta text;
alter table desconocidos add column if not exists descripcion text;
alter table desconocidos add column if not exists caja jsonb;
create table if not exists fotos (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  foto text not null
);
create index if not exists fotos_creado_idx on fotos (creado desc);
alter table fotos enable row level security;
