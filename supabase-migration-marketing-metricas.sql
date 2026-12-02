-- Métricas do Instagram (marketing): o que o relógio da fila coleta de hora em hora.
-- Código: src/lib/marketing/metricas.ts. Só números da conta e das publicações; nenhum dado de cliente.
-- Rodar uma vez no SQL Editor do Supabase. Pode ser rodado de novo sem estragar nada.

-- Uma linha por publicação (story, Reels ou post). Cada coleta troca os números pelos mais recentes.
-- "numeros" usa os nomes da própria Meta: reach, views, replies, navigation, tap_forward, tap_exit...
create table if not exists marketing_metricas (
  id uuid primary key default gen_random_uuid(),
  filial_id uuid not null,
  ig_media_id text not null,
  produto text not null check (produto in ('STORY','REELS','FEED')),
  tipo_midia text,
  publicado_em timestamptz,
  link text,
  fila_id uuid,                      -- item da fila de aprovação, quando o story saiu por ela
  titulo text,                       -- cópia do título da fila ("OS 656 · Galaxy A14")
  dados jsonb,                       -- cópia dos dados da fila (serviço, preço, modelo, duração)
  numeros jsonb not null default '{}',
  poucos_espectadores boolean not null default false,   -- a Meta não entrega número com menos de 5 espectadores
  coletado_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  unique (filial_id, ig_media_id)
);
create index if not exists marketing_metricas_data on marketing_metricas (filial_id, publicado_em desc);

-- Uma linha por dia da conta. O dia é o da Meta: vira às 05:00 de Brasília.
-- "seguidores" é a fotografia do total feita naquele dia (vazio nos dias anteriores ao começo da coleta).
create table if not exists marketing_conta_dia (
  filial_id uuid not null,
  dia date not null,
  seguidores int,
  seguindo int,
  publicacoes int,
  numeros jsonb not null default '{}',
  coletado_em timestamptz not null default now(),
  primary key (filial_id, dia)
);

-- Quando foi a última coleta (o relógio toca a cada 5 minutos, a coleta roda uma vez por hora)
alter table marketing_config add column if not exists metricas_em timestamptz;

-- Cada loja só LÊ as próprias métricas. Quem grava é o servidor, com a chave de serviço.
alter table marketing_metricas enable row level security;
alter table marketing_conta_dia enable row level security;
drop policy if exists leitura_da_loja on marketing_metricas;
create policy leitura_da_loja on marketing_metricas for select using (filial_id = public.get_filial_id());
drop policy if exists leitura_da_loja on marketing_conta_dia;
create policy leitura_da_loja on marketing_conta_dia for select using (filial_id = public.get_filial_id());
revoke insert, update, delete on marketing_metricas from authenticated, anon;
revoke insert, update, delete on marketing_conta_dia from authenticated, anon;

-- Conferência: as duas tabelas existem (vazias até a primeira coleta) e a coluna nova apareceu
select
  (select count(*) from marketing_metricas) as publicacoes_medidas,
  (select count(*) from marketing_conta_dia) as dias_da_conta,
  (select metricas_em from marketing_config limit 1) as ultima_coleta;
