-- ══════════════════════════════════════════════════════════════
-- Fechar regras de acesso que deixavam uma loja alcançar dados de outra
-- 15/12/2026
--
-- Rodar UM BLOCO POR VEZ no editor SQL do Supabase, testando as telas
-- indicadas antes de passar ao próximo. Cada bloco é uma transação:
-- se algo falhar, nada daquele bloco é aplicado.
-- Os comandos para desfazer estão no fim do arquivo.
--
-- Blocos 5A e 5B (18/12/2026): events, recond_*, filiais, empresas, contratos,
-- permissoes_cargo e sobras. Ainda faltam: campanhas e cliente_segmento_membros.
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


-- ──────────────────────────────────────────────────────────────
-- BLOCO 5A. Eventos por loja, recondicionamento por loja e sobras abertas
-- (levantamento colado em 18/12/2026)
--
-- O que muda:
--   events            cada evento ganha a loja; cada loja lê e grava só os seus.
--                     Os antigos recebem a loja pela OS, pela venda ou pelo cliente
--                     ligado a eles; os que não têm ligação nenhuma ficam guardados
--                     sem loja (não aparecem em nenhum relatório).
--   recond_*          recondicionamento por loja. O único aparelho que existe
--                     (Galaxy A23 em triagem, de 18/09) fica com a SOS: naqueles dias
--                     só a SOS abriu ordens de serviço.
--   filiais           ninguém mais cria loja direto pela API; o cadastro de conta
--                     continua criando (ele roda como dono do banco).
--   empresas          a ficha da empresa (dados da SOS) deixa de ser lida por
--                     qualquer login. Nenhuma tela usa essa tabela.
--   audit_logs        fechada: está vazia e nenhuma tela usa.
--   tac_base          continua lida por todos (tabela de modelos); ninguém mais grava
--                     direto pela API. Nenhuma tela grava nela.
--   produto_precos    passa a valer pela loja do produto.
--   configuracoes,
--   cliente_segmentos só leitura: são dados comuns a todas as lojas.
--   produto_entradas  ganha a ligação com produtos que faltava (aba Entradas do Estoque).
--
-- Testar depois: Relatórios > Logs; abrir e mudar o status de uma OS;
-- Recondicionamento; CRM (segmentos aparecem); Estoque > aba Entradas.
-- ──────────────────────────────────────────────────────────────
begin;

-- events
alter table public.events add column if not exists filial_id uuid;

update public.events e
   set filial_id = o.filial_id
  from public.ordens_servico o
 where e.filial_id is null and e.entity = 'os' and o.id = e.entity_id;

update public.events e
   set filial_id = v.filial_id
  from public.vendas v
 where e.filial_id is null and e.entity = 'venda' and v.id = e.entity_id;

-- Eventos antigos sem ligação com a OS: vale a loja do cliente citado neles.
update public.events e
   set filial_id = c.filial_id
  from public.clientes c
 where e.filial_id is null and c.id::text = e.payload->>'clienteId';

-- As telas não enviam a loja: o banco passa a preencher.
alter table public.events alter column filial_id set default public.get_filial_id();
create index if not exists idx_events_filial_data on public.events (filial_id, created_at desc);

drop policy if exists "Usuários autenticados podem inserir events" on public.events;
drop policy if exists rls_auth on public.events;
drop policy if exists rls_filial_leitura on public.events;
drop policy if exists rls_filial_insercao on public.events;
create policy rls_filial_leitura on public.events
  for select using (filial_id = public.get_filial_id());
create policy rls_filial_insercao on public.events
  for insert with check (filial_id = public.get_filial_id());

-- recondicionamento
alter table public.recond_aparelhos add column if not exists filial_id uuid;
update public.recond_aparelhos set filial_id = '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba' where filial_id is null;
alter table public.recond_aparelhos alter column filial_id set default public.get_filial_id();

drop policy if exists auth_full_access on public.recond_aparelhos;
drop policy if exists rls_filial on public.recond_aparelhos;
create policy rls_filial on public.recond_aparelhos
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

drop policy if exists auth_full_access on public.recond_passos;
drop policy if exists rls_aparelho on public.recond_passos;
create policy rls_aparelho on public.recond_passos
  using (aparelho_id in (select id from public.recond_aparelhos where filial_id = public.get_filial_id()))
  with check (aparelho_id in (select id from public.recond_aparelhos where filial_id = public.get_filial_id()));

drop policy if exists auth_full_access on public.recond_pecas;
drop policy if exists rls_aparelho on public.recond_pecas;
create policy rls_aparelho on public.recond_pecas
  using (aparelho_id in (select id from public.recond_aparelhos where filial_id = public.get_filial_id()))
  with check (aparelho_id in (select id from public.recond_aparelhos where filial_id = public.get_filial_id()));

-- filiais, empresas, audit_logs
drop policy if exists filial_insert on public.filiais;
drop policy if exists rls_auth on public.empresas;
drop policy if exists "Usuários autenticados podem inserir audit_logs" on public.audit_logs;
drop policy if exists rls_auth on public.audit_logs;

drop policy if exists "Usuários autenticados podem inserir tac_base" on public.tac_base;

-- produto_precos: pela loja do produto
drop policy if exists auth_precos_ins on public.produto_precos;
drop policy if exists rls_auth on public.produto_precos;
drop policy if exists rls_produto on public.produto_precos;
create policy rls_produto on public.produto_precos
  using (produto_id in (select id from public.produtos where filial_id = public.get_filial_id()))
  with check (produto_id in (select id from public.produtos where filial_id = public.get_filial_id()));

-- dados comuns a todas as lojas: só leitura
drop policy if exists so_logados on public.configuracoes;
drop policy if exists leitura on public.configuracoes;
create policy leitura on public.configuracoes
  for select to authenticated using (true);

drop policy if exists rls_auth on public.cliente_segmentos;
drop policy if exists leitura on public.cliente_segmentos;
create policy leitura on public.cliente_segmentos
  for select to authenticated using (true);

-- Estoque > aba Entradas: a tela pede o nome do produto junto da entrada, e para isso
-- o banco precisa saber que produto_entradas.produto_id aponta para produtos.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.produto_entradas'::regclass
                    and conname = 'produto_entradas_produto_id_fkey') then
    alter table public.produto_entradas
      add constraint produto_entradas_produto_id_fkey
      foreign key (produto_id) references public.produtos (id);
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- Conferência do bloco 5A (colar o resultado).
select '1 eventos por loja' as tipo, coalesce(left(e.filial_id::text, 8), 'sem loja') as tabela,
       count(*)::text as nome, '' as detalhe
  from public.events e group by 2
union all
select '2 recondicionamento', coalesce(left(a.filial_id::text, 8), 'sem loja'), count(*)::text, ''
  from public.recond_aparelhos a group by 2
union all
select '3 regra', p.tablename::text, p.policyname::text,
       p.cmd || ' | ' || array_to_string(p.roles, ',') || ' | usando: ' || coalesce(p.qual, '-') || ' | conferindo: ' || coalesce(p.with_check, '-')
  from pg_policies p
 where p.schemaname = 'public'
   and p.tablename in ('events', 'recond_aparelhos', 'recond_passos', 'recond_pecas', 'filiais', 'empresas',
                       'audit_logs', 'tac_base', 'produto_precos', 'configuracoes', 'cliente_segmentos',
                       'campanhas', 'cliente_segmento_membros', 'contratos', 'permissoes_cargo')
union all
select '4 ligacao', k.conrelid::regclass::text, k.conname::text, pg_get_constraintdef(k.oid)
  from pg_constraint k
 where k.conrelid in ('public.produto_entradas'::regclass, 'public.contratos'::regclass, 'public.permissoes_cargo'::regclass)
   and k.contype in ('f', 'u', 'p')
union all
select '5 indice', i.tablename::text, i.indexname::text, i.indexdef
  from pg_indexes i
 where i.schemaname = 'public' and i.tablename in ('contratos', 'permissoes_cargo')
order by 1, 2, 3;


-- ──────────────────────────────────────────────────────────────
-- BLOCO 5B. Contratos e permissões por cargo: um conjunto por loja
-- Rodar depois do 5A.
--
-- Hoje existe um contrato só e duas permissões, valendo para as 23 lojas:
-- qualquer loja que editasse mudava para todas. Cada loja recebe a sua cópia
-- (nada some para ninguém) e passa a ver e editar só a dela. Os originais
-- ficam com a SOS.
--
-- Testar depois: Contratos (lista e edição); abrir uma OS e conferir que o
-- termo continua saindo na impressão; Configurações > Permissões.
-- ──────────────────────────────────────────────────────────────
begin;

-- contratos
alter table public.contratos add column if not exists filial_id uuid;

insert into public.contratos
  (filial_id, empresa_id, tipo, titulo, conteudo, ativo, imprimir_na_os,
   requer_assinatura_cliente, requer_assinatura_gestor, permite_assinatura_digital, created_at, updated_at)
select f.id, c.empresa_id, c.tipo, c.titulo, c.conteudo, c.ativo, c.imprimir_na_os,
       c.requer_assinatura_cliente, c.requer_assinatura_gestor, c.permite_assinatura_digital, c.created_at, c.updated_at
  from public.contratos c
 cross join public.filiais f
 where c.filial_id is null and f.id <> '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba';

update public.contratos set filial_id = '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba' where filial_id is null;
alter table public.contratos alter column filial_id set default public.get_filial_id();

drop policy if exists rls_auth on public.contratos;
drop policy if exists rls_filial on public.contratos;
create policy rls_filial on public.contratos
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

-- permissoes_cargo
alter table public.permissoes_cargo add column if not exists filial_id uuid;

insert into public.permissoes_cargo (filial_id, empresa_id, cargo, modulo, permitido)
select f.id, pc.empresa_id, pc.cargo, pc.modulo, pc.permitido
  from public.permissoes_cargo pc
 cross join public.filiais f
 where pc.filial_id is null and f.id <> '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba';

update public.permissoes_cargo set filial_id = '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba' where filial_id is null;
alter table public.permissoes_cargo alter column filial_id set default public.get_filial_id();

drop policy if exists so_logados on public.permissoes_cargo;
drop policy if exists rls_filial on public.permissoes_cargo;
create policy rls_filial on public.permissoes_cargo
  using (filial_id = public.get_filial_id())
  with check (filial_id = public.get_filial_id());

commit;

notify pgrst, 'reload schema';

-- Conferência do bloco 5B (colar o resultado): 23 lojas com 1 contrato e 2 permissões cada.
select '1 contratos' as tipo, count(distinct filial_id)::text || ' lojas' as tabela,
       count(*)::text || ' linhas' as nome, count(*) filter (where filial_id is null)::text || ' sem loja' as detalhe
  from public.contratos
union all
select '2 permissoes', count(distinct filial_id)::text || ' lojas', count(*)::text || ' linhas',
       count(*) filter (where filial_id is null)::text || ' sem loja'
  from public.permissoes_cargo
union all
select '3 regra', p.tablename::text, p.policyname::text,
       p.cmd || ' | usando: ' || coalesce(p.qual, '-') || ' | conferindo: ' || coalesce(p.with_check, '-')
  from pg_policies p
 where p.schemaname = 'public' and p.tablename in ('contratos', 'permissoes_cargo')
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

-- Desfazer o bloco 5A, parte por parte (só a que deu problema):
-- events (volta "qualquer logado lê e grava"):
--   drop policy rls_filial_leitura on public.events; drop policy rls_filial_insercao on public.events;
--   create policy rls_auth on public.events for select using (auth.uid() is not null);
--   create policy "Usuários autenticados podem inserir events" on public.events for insert to authenticated with check (true);
-- recondicionamento:
--   drop policy rls_filial on public.recond_aparelhos; drop policy rls_aparelho on public.recond_passos; drop policy rls_aparelho on public.recond_pecas;
--   create policy auth_full_access on public.recond_aparelhos for all to authenticated using (true) with check (true);
--   create policy auth_full_access on public.recond_passos for all to authenticated using (true) with check (true);
--   create policy auth_full_access on public.recond_pecas for all to authenticated using (true) with check (true);
-- filiais / empresas / audit_logs:
--   create policy filial_insert on public.filiais for insert with check (true);
--   create policy rls_auth on public.empresas for select using (auth.uid() is not null);
--   create policy rls_auth on public.audit_logs for select using (auth.uid() is not null);
--   create policy "Usuários autenticados podem inserir audit_logs" on public.audit_logs for insert to authenticated with check (true);
-- tac_base:
--   create policy "Usuários autenticados podem inserir tac_base" on public.tac_base for insert to authenticated with check (true);
-- produto_precos:
--   drop policy rls_produto on public.produto_precos;
--   create policy rls_auth on public.produto_precos for select using (auth.uid() is not null);
--   create policy auth_precos_ins on public.produto_precos for insert to authenticated with check (true);
-- configuracoes / cliente_segmentos:
--   drop policy leitura on public.configuracoes; create policy so_logados on public.configuracoes for all to authenticated using (true) with check (true);
--   drop policy leitura on public.cliente_segmentos; create policy rls_auth on public.cliente_segmentos for all using (auth.uid() is not null) with check (auth.uid() is not null);
-- ligação das entradas de estoque:
--   alter table public.produto_entradas drop constraint produto_entradas_produto_id_fkey;

-- Desfazer o bloco 5B (as cópias por loja ficam; só as regras voltam a ser abertas):
--   drop policy rls_filial on public.contratos; create policy rls_auth on public.contratos for all using (auth.uid() is not null) with check (auth.uid() is not null);
--   drop policy rls_filial on public.permissoes_cargo; create policy so_logados on public.permissoes_cargo for all to authenticated using (true) with check (true);
