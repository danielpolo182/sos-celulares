-- Conserto da lista de compras (Compras > Lista de compras)
-- Rodar inteiro no SQL Editor do Supabase. É uma transação: se algo falhar, nada muda.
--
-- A função calcular_lista_compras falhava sempre, por dois motivos:
--   1) "column reference produto_id is ambiguous": as colunas de saída da função têm os
--      mesmos nomes usados dentro da consulta (produto_id, qtd_total, qtd_media, slope);
--   2) ela lia produtos.preco_custo, coluna que não existe nesta base. O custo de
--      referência passa a ser o custo médio do produto e, na falta dele, o custo unitário.
-- O cálculo em si (média semanal de saídas, tendência, quantidade sugerida) não mudou.
begin;

drop function if exists public.calcular_lista_compras(uuid, integer);

create function public.calcular_lista_compras(
  p_filial_id    uuid,
  p_periodo_dias integer
)
returns table (
  produto_id    uuid,
  nome          text,
  categoria     text,
  estoque_atual integer,
  qtd_total     numeric,
  qtd_media     numeric,
  slope         numeric,
  tendencia     text,
  qtd_sugerida  integer,
  preco_custo   numeric,
  na_blacklist  boolean
)
language plpgsql
stable
as $$
#variable_conflict use_column
declare
  v_inicio date := current_date - p_periodo_dias;
begin
  return query
  with saidas_semanais as (
    select
      me.produto_id as pid,
      (extract(epoch from date_trunc('week', me.created_at)) / 604800)::numeric as semana_num,
      sum(me.quantidade)::numeric as qtd_semana
    from public.movimentacoes_estoque me
    where me.filial_id = p_filial_id
      and me.tipo = 'saida'
      and me.created_at >= v_inicio
    group by me.produto_id, date_trunc('week', me.created_at)
  ),
  regressao as (
    select
      s.pid,
      count(*)::numeric  as n_semanas,
      sum(s.qtd_semana)  as total,
      avg(s.qtd_semana)  as media,
      (count(*) * sum(s.semana_num * s.qtd_semana) - sum(s.semana_num) * sum(s.qtd_semana))
        / nullif(count(*) * sum(s.semana_num * s.semana_num) - sum(s.semana_num) * sum(s.semana_num), 0)
        as inclinacao
    from saidas_semanais s
    group by s.pid
  )
  select
    p.id,
    p.nome::text,
    p.categoria::text,
    coalesce(p.estoque_atual, 0)::integer,
    coalesce(r.total, 0)::numeric,
    coalesce(r.media, 0)::numeric,
    coalesce(r.inclinacao, 0)::numeric,
    (case
      when r.pid is null                                               then 'estavel'
      when r.n_semanas <= 8 and r.inclinacao > 0 and r.media > 0      then 'lancamento'
      when r.inclinacao > 0 and abs(r.inclinacao) / nullif(r.media, 0) > 0.15 then 'alta'
      when r.inclinacao < 0 and abs(r.inclinacao) / nullif(r.media, 0) > 0.15 then 'baixa'
      else 'estavel'
    end)::text,
    greatest(1, round(coalesce(r.media, 0) * (p_periodo_dias / 7.0)))::integer,
    coalesce(nullif(p.custo_medio, 0), p.custo_unit, 0)::numeric,
    exists (
      select 1 from public.compras_blacklist bl
      where bl.produto_id = p.id and bl.filial_id = p_filial_id
    )
  from public.produtos p
  left join regressao r on r.pid = p.id
  where p.filial_id = p_filial_id
    and p.deleted_at is null
    and p.ativo = true
    and (r.pid is not null or p.estoque_atual = 0)
  order by
    case when r.pid is null then 1 else 0 end,
    r.total desc nulls last;
end;
$$;

grant execute on function public.calcular_lista_compras(uuid, integer) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Conferência (colar o resultado): a função roda e devolve os produtos da SOS.
-- Hoje a loja tem 19 produtos ativos, todos com estoque zero, então "itens" deve dar 19.
select count(*)                                   as itens,
       count(*) filter (where qtd_total > 0)      as com_saida_no_periodo,
       count(*) filter (where estoque_atual = 0)  as com_estoque_zero,
       count(*) filter (where na_blacklist)       as na_blacklist
from public.calcular_lista_compras('78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba', 30);
