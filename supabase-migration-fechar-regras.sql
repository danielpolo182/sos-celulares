-- ══════════════════════════════════════════════════════════════
-- Fechar regras de acesso que deixavam uma loja alcançar dados de outra
-- 15/12/2026
--
-- Rodar UM BLOCO POR VEZ no editor SQL do Supabase, testando as telas
-- indicadas antes de passar ao próximo. Cada bloco é uma transação:
-- se algo falhar, nada daquele bloco é aplicado.
-- Os comandos para desfazer estão no fim do arquivo.
--
-- Não entram aqui (precisam de decisão): perfis, events, contratos,
-- cliente_segmentos, recond_*, filiais, permissões por loja.
-- ══════════════════════════════════════════════════════════════


-- ──────────────────────────────────────────────────────────────
-- BLOCO 1. Tabelas que hoje abrem até sem login
-- Testar depois: Configurações > campos personalizados aparecem;
-- Compras (lista de compras) abre; menu lateral igual.
-- ──────────────────────────────────────────────────────────────
begin;

alter table public.campos_personalizados enable row level security;
drop policy if exists rls_filial on public.campos_personalizados;
create policy rls_filial on public.campos_personalizados
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

alter table public.compras_blacklist enable row level security;
drop policy if exists rls_filial on public.compras_blacklist;
create policy rls_filial on public.compras_blacklist
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

alter table public.pedidos_compra enable row level security;
drop policy if exists rls_filial on public.pedidos_compra;
create policy rls_filial on public.pedidos_compra
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

-- Filhas da lista de compras: valem pela loja do pedido.
alter table public.pedido_itens enable row level security;
drop policy if exists rls_pedido on public.pedido_itens;
create policy rls_pedido on public.pedido_itens
  using (pedido_id in (select id from public.pedidos_compra where filial_id = public.get_filial_id()))
  with check (pedido_id in (select id from public.pedidos_compra where filial_id = public.get_filial_id()));

alter table public.pedido_recebimentos enable row level security;
drop policy if exists rls_pedido on public.pedido_recebimentos;
create policy rls_pedido on public.pedido_recebimentos
  using (pedido_id in (select id from public.pedidos_compra where filial_id = public.get_filial_id()))
  with check (pedido_id in (select id from public.pedidos_compra where filial_id = public.get_filial_id()));

-- Configurações gerais (sem coluna de loja): continuam como hoje para quem
-- tem login; deixam de abrir para quem não tem.
alter table public.configuracoes enable row level security;
drop policy if exists so_logados on public.configuracoes;
create policy so_logados on public.configuracoes
  for all to authenticated using (true) with check (true);

alter table public.permissoes_cargo enable row level security;
drop policy if exists so_logados on public.permissoes_cargo;
create policy so_logados on public.permissoes_cargo
  for all to authenticated using (true) with check (true);

commit;

-- Conferência do bloco 1: o que ainda está sem regra nenhuma (colar o resultado).
select c.relname as tabela_sem_rls
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
order by 1;


-- ──────────────────────────────────────────────────────────────
-- BLOCO 2. Tabelas em que qualquer usuário logado podia tudo
-- Testar depois: Estoque > entrada manual de um produto e histórico de
-- entradas; Garantia de produtos abre; detalhe de uma venda abre;
-- Compras > Nova compra abre e lista só as compras da loja.
-- ──────────────────────────────────────────────────────────────
begin;

-- Compras gravadas sem loja: recebem a loja de quem as lançou.
update public.compras c
   set filial_id = p.filial_id
  from public.perfis p
 where c.filial_id is null and p.id = c.usuario_id;

do $$
begin
  if exists (select 1 from public.compras where filial_id is null) then
    raise exception 'Ainda há compra sem loja; o bloco 2 não foi aplicado.';
  end if;
end $$;

-- A tela de compras não envia a loja: o banco passa a preencher.
alter table public.compras alter column filial_id set default public.get_filial_id();

alter table public.compras enable row level security;
drop policy if exists compras_autenticado on public.compras;
drop policy if exists rls_filial on public.compras;
create policy rls_filial on public.compras
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

alter table public.compra_itens enable row level security;
drop policy if exists compra_itens_autenticado on public.compra_itens;
drop policy if exists rls_compra on public.compra_itens;
create policy rls_compra on public.compra_itens
  using (compra_id in (select id from public.compras where filial_id = public.get_filial_id()))
  with check (compra_id in (select id from public.compras where filial_id = public.get_filial_id()));

alter table public.produto_entradas enable row level security;
drop policy if exists produto_entradas_autenticado on public.produto_entradas;
drop policy if exists auth_entradas_ins on public.produto_entradas;
drop policy if exists rls_auth on public.produto_entradas;
drop policy if exists rls_produto on public.produto_entradas;
create policy rls_produto on public.produto_entradas
  using (produto_id in (select id from public.produtos where filial_id = public.get_filial_id()))
  with check (produto_id in (select id from public.produtos where filial_id = public.get_filial_id()));

alter table public.garantias_produtos enable row level security;
drop policy if exists garantias_produtos_autenticado on public.garantias_produtos;
drop policy if exists rls_filial on public.garantias_produtos;
create policy rls_filial on public.garantias_produtos
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

alter table public.venda_alteracoes enable row level security;
drop policy if exists venda_alteracoes_autenticado on public.venda_alteracoes;
drop policy if exists rls_filial on public.venda_alteracoes;
create policy rls_filial on public.venda_alteracoes
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

commit;

-- Conferência do bloco 2 (colar o resultado).
select tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('compras', 'compra_itens', 'produto_entradas', 'garantias_produtos', 'venda_alteracoes')
order by 1, 2;


-- ──────────────────────────────────────────────────────────────
-- BLOCO 3. Inserção livre em tabelas que já têm a regra da loja
-- Rodar em horário calmo. Testar depois: cadastrar cliente, abrir uma OS,
-- venda de teste no PDV, sangria ou suprimento no caixa, marcar uma rotina,
-- registrar um envio de mensagem em Rotinas ou no CRM, entrada de estoque.
-- ──────────────────────────────────────────────────────────────
begin;

-- Registros de mensagem gravados sem loja: recebem a loja do cliente.
update public.wa_logs w
   set filial_id = c.filial_id
  from public.clientes c
 where w.filial_id is null and c.id = w.cliente_id;

-- Rotinas e CRM não enviam a loja: o banco passa a preencher.
alter table public.wa_logs alter column filial_id set default public.get_filial_id();

drop policy if exists "auth_caixa_ins" on public.caixa_movimentos;
drop policy if exists "Usuários autenticados podem inserir clientes" on public.clientes;
drop policy if exists "auth_confhist_ins" on public.config_historico;
drop policy if exists "auth_ins" on public.estoque_movimentos;
drop policy if exists "auth_fornecedores_ins" on public.fornecedores;
drop policy if exists "auth_garantias_ins" on public.garantias;
drop policy if exists "Usuários autenticados podem inserir movimentacoes" on public.movimentacoes_estoque;
drop policy if exists "Usuários autenticados podem inserir OS" on public.ordens_servico;
drop policy if exists "Usuários autenticados podem inserir os_itens" on public.os_itens;
drop policy if exists "auth_orc_ins" on public.os_orcamento_itens;
drop policy if exists "auth_pend_ins" on public.pdv_pendencias_regularizacao;
drop policy if exists "auth_perm_ins" on public.perfis_permissoes;
drop policy if exists "auth_exec_ins" on public.rotina_execucoes;
drop policy if exists "auth_tarefas_ins" on public.rotina_tarefas;
drop policy if exists "auth_sysconfig_ins" on public.sistema_config;
drop policy if exists "Usuários autenticados podem inserir venda_itens" on public.venda_itens;
drop policy if exists "Usuários autenticados podem inserir vendas" on public.vendas;
drop policy if exists "auth_wa_ins" on public.wa_logs;

commit;

-- Conferência do bloco 3: regras "vale para qualquer um" que sobraram (colar o resultado).
select tablename, policyname, cmd, array_to_string(roles, ',') as papeis
from pg_policies
where schemaname = 'public' and (qual = 'true' or with_check = 'true')
order by 1, 2;


-- ══════════════════════════════════════════════════════════════
-- PARA DESFAZER (só se uma tela parar de funcionar)
-- ══════════════════════════════════════════════════════════════

-- Desfazer o bloco 1 (volta a abrir sem login):
-- alter table public.campos_personalizados disable row level security;
-- alter table public.compras_blacklist disable row level security;
-- alter table public.pedidos_compra disable row level security;
-- alter table public.pedido_itens disable row level security;
-- alter table public.pedido_recebimentos disable row level security;
-- alter table public.configuracoes disable row level security;
-- alter table public.permissoes_cargo disable row level security;

-- Desfazer o bloco 2 (volta "qualquer logado pode tudo" na tabela que deu problema):
-- create policy compras_autenticado on public.compras for all to authenticated using (true) with check (true);
-- create policy compra_itens_autenticado on public.compra_itens for all to authenticated using (true) with check (true);
-- create policy produto_entradas_autenticado on public.produto_entradas for all to authenticated using (true) with check (true);
-- create policy garantias_produtos_autenticado on public.garantias_produtos for all to authenticated using (true) with check (true);
-- create policy venda_alteracoes_autenticado on public.venda_alteracoes for all to authenticated using (true) with check (true);

-- Desfazer o bloco 3 (volta a inserção livre na tabela que deu problema; trocar o nome):
-- create policy desfazer_insercao on public.NOME_DA_TABELA for insert to authenticated with check (true);
