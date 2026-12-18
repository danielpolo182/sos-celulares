-- ══════════════════════════════════════════════════════════════
-- Fechar regras de acesso que deixavam uma loja alcançar dados de outra
-- 15/12/2026
--
-- Rodar UM BLOCO POR VEZ no editor SQL do Supabase, testando as telas
-- indicadas antes de passar ao próximo. Cada bloco é uma transação:
-- se algo falhar, nada daquele bloco é aplicado.
-- Os comandos para desfazer estão no fim do arquivo.
--
-- Ainda faltam (bloco 5, depois do levantamento que está antes do rodapé):
-- events, contratos, cliente_segmentos, permissoes_cargo, recond_*, filiais.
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


-- ──────────────────────────────────────────────────────────────
-- BLOCO 4. Usuários (perfis): quem pode mexer em cargo e acessos
-- Decisão do Daniel em 15/12/2026: só o administrador da loja altera
-- cargo, acessos e situação; cada usuário altera apenas o próprio
-- nome e a própria cor.
--
-- Fecha também um caminho de invasão entre lojas: qualquer conta podia
-- apagar o próprio perfil e recriá-lo dentro de outra loja como admin.
--
-- Ordem: rodar o TESTE DO BLOCO 4 (logo abaixo), depois este bloco,
-- depois o teste de novo.
-- Testar depois na tela: Usuários e Configurações abrem normalmente.
-- ──────────────────────────────────────────────────────────────
begin;

create or replace function public.perfis_protege_alteracao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_papel  text;
  v_filial uuid;
  v_admin  boolean;
  v_livres text[] := array['nome', 'avatar_cor', 'updated_at'];
begin
  -- Sem usuário na chamada: editor SQL, rotas do servidor com a chave de
  -- serviço e o gatilho de cadastro. Esses passam.
  if v_uid is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select papel, filial_id into v_papel, v_filial
    from public.perfis where id = v_uid;

  v_admin := v_filial is not null
         and v_filial = old.filial_id
         and coalesce(v_papel in ('admin', 'administrador'), false);

  if tg_op = 'DELETE' then
    if old.id = v_uid then
      raise exception 'Ninguém pode excluir o próprio usuário.' using errcode = '42501';
    end if;
    if not v_admin then
      raise exception 'Só o administrador da loja pode excluir usuários.' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.id is distinct from old.id or new.filial_id is distinct from old.filial_id then
    raise exception 'A loja de um usuário não pode ser trocada por aqui.' using errcode = '42501';
  end if;

  if v_admin then
    return new;
  end if;

  -- Quem não é administrador só muda o próprio nome e a própria cor.
  if old.id = v_uid and (to_jsonb(new) - v_livres) = (to_jsonb(old) - v_livres) then
    return new;
  end if;

  raise exception 'Só o administrador da loja pode alterar cargo, acessos e situação de usuários.'
    using errcode = '42501';
end;
$$;

drop trigger if exists perfis_protege_alteracao on public.perfis;
create trigger perfis_protege_alteracao
  before update or delete on public.perfis
  for each row execute function public.perfis_protege_alteracao();

-- Criar perfil pelo aplicativo: só sobra a regra da loja (rls_filial).
-- Todo perfil nasce pelo gatilho de cadastro, que não depende destas regras.
drop policy if exists "Usuários autenticados podem inserir perfis" on public.perfis;
drop policy if exists perfis_insert_proprio on public.perfis;

commit;

-- Conferência do bloco 4 (colar o resultado): deve sobrar só rls_filial
-- e aparecer o gatilho perfis_protege_alteracao.
select 'regra' as tipo, policyname as nome, cmd as detalhe
  from pg_policies where schemaname = 'public' and tablename = 'perfis'
union all
select 'gatilho', tgname, case when tgenabled = 'O' then 'ligado' else 'desligado' end
  from pg_trigger
 where tgrelid = 'public.perfis'::regclass and not tgisinternal
order by 1, 2;


-- ──────────────────────────────────────────────────────────────
-- TESTE DO BLOCO 4. Não grava nada.
-- Simula o usuário da SOS primeiro como administrador e depois como
-- técnico, tentando cada alteração. O resultado aparece DENTRO DE UMA
-- MENSAGEM DE ERRO, de propósito: é o erro no fim que desfaz tudo o que
-- o teste tentou. Colar a mensagem inteira.
-- Antes do bloco 4, pelo menos os casos 4, 6 e 9 aparecem como FUROU.
-- Depois do bloco 4, todos devem aparecer como ok, e as recusas dos
-- casos 3, 4, 6 e 8 devem trazer a mensagem da nova regra.
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_loja constant uuid := '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba';
  v_id   uuid;
  v_n    integer;
  v_res  text := '';
begin
  select id into v_id from public.perfis where filial_id = v_loja limit 1;
  if v_id is null then
    raise exception 'Teste não rodou: não achei usuário na loja SOS.';
  end if;

  -- ── Como administrador ──
  update public.perfis set papel = 'admin' where id = v_id;
  perform set_config('request.jwt.claim.sub', v_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    update public.perfis set nome = nome || ' x' where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n1. admin muda o próprio nome: ' || case when sqlerrm::int > 0 then 'ok (permitiu)' else 'FALHOU (0 linhas)' end;
    when others then v_res := v_res || E'\n1. admin muda o próprio nome: FALHOU (' || sqlerrm || ')';
  end;

  begin
    update public.perfis set papel = 'gerente', ativo = not ativo where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n2. admin muda cargo e situação: ' || case when sqlerrm::int > 0 then 'ok (permitiu)' else 'FALHOU (0 linhas)' end;
    when others then v_res := v_res || E'\n2. admin muda cargo e situação: FALHOU (' || sqlerrm || ')';
  end;

  begin
    delete from public.perfis where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n3. admin apaga o próprio perfil: ' || case when sqlerrm::int > 0 then 'FUROU (permitiu)' else 'ok (recusou)' end;
    when others then v_res := v_res || E'\n3. admin apaga o próprio perfil: ok (recusou: ' || left(sqlerrm, 70) || ')';
  end;

  -- ── Como técnico ──
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  update public.perfis set papel = 'tecnico' where id = v_id;
  perform set_config('request.jwt.claim.sub', v_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    update public.perfis set papel = 'admin' where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n4. técnico vira admin: ' || case when sqlerrm::int > 0 then 'FUROU (permitiu)' else 'ok (recusou)' end;
    when others then v_res := v_res || E'\n4. técnico vira admin: ok (recusou: ' || left(sqlerrm, 70) || ')';
  end;

  begin
    update public.perfis set nome = nome || ' x', avatar_cor = '#000000' where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n5. técnico muda o próprio nome e cor: ' || case when sqlerrm::int > 0 then 'ok (permitiu)' else 'FALHOU (0 linhas)' end;
    when others then v_res := v_res || E'\n5. técnico muda o próprio nome e cor: FALHOU (' || sqlerrm || ')';
  end;

  begin
    update public.perfis set ativo = not ativo where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n6. técnico muda a própria situação: ' || case when sqlerrm::int > 0 then 'FUROU (permitiu)' else 'ok (recusou)' end;
    when others then v_res := v_res || E'\n6. técnico muda a própria situação: ok (recusou: ' || left(sqlerrm, 70) || ')';
  end;

  begin
    update public.perfis set filial_id = gen_random_uuid() where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n7. técnico troca a própria loja: ' || case when sqlerrm::int > 0 then 'FUROU (permitiu)' else 'ok (recusou)' end;
    when others then v_res := v_res || E'\n7. técnico troca a própria loja: ok (recusou: ' || left(sqlerrm, 70) || ')';
  end;

  begin
    delete from public.perfis where id = v_id;
    get diagnostics v_n = row_count;
    raise exception using errcode = 'T0001', message = v_n::text;
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n8. técnico apaga o próprio perfil: ' || case when sqlerrm::int > 0 then 'FUROU (permitiu)' else 'ok (recusou)' end;
    when others then v_res := v_res || E'\n8. técnico apaga o próprio perfil: ok (recusou: ' || left(sqlerrm, 70) || ')';
  end;

  -- Criar um perfil de admin em uma loja qualquer. A chave estrangeira
  -- barra o identificador inventado, mas só depois das regras: se o erro
  -- for o da chave (23503), as regras deixaram passar.
  begin
    insert into public.perfis (id, filial_id, nome, papel) values (gen_random_uuid(), gen_random_uuid(), 'teste', 'admin');
    raise exception using errcode = 'T0001', message = '1';
  exception
    when sqlstate 'T0001' then v_res := v_res || E'\n9. criar perfil de admin em outra loja: FUROU (permitiu)';
    when sqlstate '23503' or sqlstate '23502' then v_res := v_res || E'\n9. criar perfil de admin em outra loja: FUROU (as regras deixaram passar)';
    when sqlstate '42501' then v_res := v_res || E'\n9. criar perfil de admin em outra loja: ok (recusou)';
    when others then v_res := v_res || E'\n9. criar perfil de admin em outra loja: conferir (' || sqlstate || ' ' || sqlerrm || ')';
  end;

  raise exception E'RESULTADO DO TESTE (nada foi gravado):%', v_res;
end;
$$;


-- ──────────────────────────────────────────────────────────────
-- LEVANTAMENTO PARA O BLOCO 5. Só leitura: não muda nada.
-- Mostra as regras atuais das tabelas que ainda faltam fechar, se a
-- proteção por linha está ligada em cada uma, como rodam as funções do
-- cadastro de loja nova e as ligações da tabela de entradas de estoque.
-- Rodar e colar o resultado inteiro.
-- ──────────────────────────────────────────────────────────────
with tabelas(nome) as (values
  ('events'), ('contratos'), ('cliente_segmentos'), ('permissoes_cargo'),
  ('recond_aparelhos'), ('recond_passos'), ('recond_pecas'), ('filiais'), ('empresas'),
  ('audit_logs'), ('tac_base'), ('produto_precos'), ('fechamentos_dia'),
  ('configuracoes'), ('fornecedor_pecas'), ('produto_entradas')
)
select '1 protecao' as tipo, c.relname::text as tabela,
       case when c.relrowsecurity then 'ligada' else 'DESLIGADA' end as nome, '' as detalhe
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relname in (select nome from tabelas)
union all
select '2 regra', p.tablename::text, p.policyname::text,
       p.cmd || ' | ' || array_to_string(p.roles, ',') || ' | usando: ' || coalesce(p.qual, '-') || ' | conferindo: ' || coalesce(p.with_check, '-')
  from pg_policies p
 where p.schemaname = 'public' and p.tablename in (select nome from tabelas)
union all
select '3 gatilho', t.tgrelid::regclass::text, t.tgname::text,
       'chama ' || t.tgfoid::regproc::text
  from pg_trigger t
 where not t.tgisinternal
   and (t.tgrelid = 'auth.users'::regclass
     or t.tgrelid in (select ('public.' || nome)::regclass from tabelas))
union all
select '4 funcao', f.proname::text,
       case when f.prosecdef then 'roda como dono' else 'roda como quem chama' end,
       'dono: ' || pg_get_userbyid(f.proowner) || ' | ' || left(regexp_replace(f.prosrc, '\s+', ' ', 'g'), 700)
  from pg_proc f join pg_namespace n on n.oid = f.pronamespace
 where (n.nspname = 'public' and f.proname = 'get_filial_id')
    or f.oid in (select g.tgfoid from pg_trigger g
                  where not g.tgisinternal
                    and g.tgrelid in ('auth.users'::regclass, 'public.perfis'::regclass))
union all
select '5 ligacao', k.conrelid::regclass::text, k.conname::text, pg_get_constraintdef(k.oid)
  from pg_constraint k
 where k.contype = 'f' and k.conrelid = 'public.produto_entradas'::regclass
order by 1, 2, 3;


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

-- Desfazer o bloco 4 (volta qualquer usuário da loja a alterar cargos e acessos):
-- drop trigger if exists perfis_protege_alteracao on public.perfis;
-- drop function if exists public.perfis_protege_alteracao();
-- create policy "Usuários autenticados podem inserir perfis" on public.perfis for insert to authenticated with check (true);
-- create policy perfis_insert_proprio on public.perfis for insert with check (id = auth.uid());
