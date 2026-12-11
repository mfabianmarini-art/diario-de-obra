-- =====================================================================
--  Diário de Obra CAPE — esquema do banco (Supabase / PostgreSQL)
--  Cole este arquivo inteiro no SQL Editor do Supabase e execute.
-- =====================================================================

-- e-mail do gestor padrão: entra como gestor em toda obra nova e não pode
-- ser removido nem rebaixado pela equipe.
create or replace function public.email_admin()
returns text
language sql
immutable
as $$
  select 'matheus.marini@cape.eng.br';
$$;

create or replace function public.eh_admin(p_user uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_user and lower(u.email) = lower(public.email_admin())
  );
$$;

-- ---------- perfis -------------------------------------------------
create table if not exists public.perfis (
  id          uuid primary key references auth.users (id) on delete cascade,
  nome        text not null default '',
  crea        text,
  admin       boolean not null default false,
  criado_em   timestamptz not null default now()
);

alter table public.perfis add column if not exists admin boolean not null default false;

-- cria o perfil automaticamente quando um usuário é criado
create or replace function public.cria_perfil()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.perfis (id, nome, admin)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    lower(new.email) = lower(public.email_admin())
  )
  on conflict (id) do update set admin = excluded.admin;
  return new;
end;
$$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.cria_perfil();

-- ---------- obras --------------------------------------------------
create table if not exists public.obras (
  id           uuid primary key default gen_random_uuid(),
  nome         text not null,
  endereco     text,
  contratante  text,
  executante   text,
  rt           text,
  crea         text,
  art          text,
  inicio       date,
  prazo        text,
  criado_por   uuid not null references auth.users (id) on delete restrict,
  criado_em    timestamptz not null default now()
);

-- ---------- membros da obra ----------------------------------------
-- papel: 'gestor' administra a obra e o time; 'campo' lança diários.
create table if not exists public.obra_membros (
  obra_id   uuid not null references public.obras (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  papel     text not null default 'campo' check (papel in ('gestor', 'campo')),
  criado_em timestamptz not null default now(),
  primary key (obra_id, user_id)
);

create index if not exists obra_membros_user_idx on public.obra_membros (user_id);

-- ---------- diários ------------------------------------------------
create table if not exists public.diarios (
  id             uuid primary key default gen_random_uuid(),
  obra_id        uuid not null references public.obras (id) on delete cascade,
  data           date not null,
  folha          text not null default '',
  clima          jsonb not null default '{"manha":"Bom","tarde":"Bom","horasParadas":"","obs":""}'::jsonb,
  efetivo        jsonb not null default '[]'::jsonb,
  servicos       jsonb not null default '[]'::jsonb,
  materiais      jsonb not null default '[]'::jsonb,
  ocorrencias    text not null default '',
  fotos_qtd      text not null default '',
  fotos_assunto  text not null default '',
  fotos          jsonb not null default '[]'::jsonb,
  ass_rt         text not null default '',
  ass_enc        text not null default '',
  ass_cont       text not null default '',
  ass_rt_img     text,
  ass_enc_img    text,
  ass_cont_img   text,
  autor_id       uuid not null references auth.users (id) on delete restrict,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  unique (obra_id, data)
);

create index if not exists diarios_obra_data_idx on public.diarios (obra_id, data desc);

alter table public.diarios add column if not exists fotos jsonb not null default '[]'::jsonb;
alter table public.diarios add column if not exists ass_rt_img text;
alter table public.diarios add column if not exists ass_enc_img text;
alter table public.diarios add column if not exists ass_cont_img text;

-- ---------- colunas resumo ----------------------------------------
-- O histórico mostra só o total de pessoas, a contagem de serviços e quantas
-- fotos o dia tem. Antes precisava baixar os blocos `efetivo` e `servicos`
-- inteiros de até 200 dias para calcular isso no servidor — centenas de kB de
-- JSON por abertura da tela mais visitada. Agora os três ficam gravados como
-- inteiro e a lista transfere três números por linha.
--
-- São colunas comuns mantidas por trigger, e não colunas geradas, de propósito:
-- coluna gerada cria dependência da função e trava a reexecução deste arquivo.

alter table public.diarios add column if not exists efetivo_total integer not null default 0;
alter table public.diarios add column if not exists servicos_qtd  integer not null default 0;
alter table public.diarios add column if not exists fotos_num      integer not null default 0;

create or replace function public.soma_efetivo(p jsonb)
returns integer
language sql
immutable
as $fn$
  select coalesce((
    select sum(
      -- o campo vem de <input>, então pode chegar vazio ou com texto:
      -- sem o teste um valor inesperado derrubaria o salvamento do dia
      case when e->>'qtd' ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
           then trim(e->>'qtd')::numeric
           else 0 end
    )::int
    from jsonb_array_elements(
      case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end
    ) e
  ), 0);
$fn$;

create or replace function public.conta_servicos(p jsonb)
returns integer
language sql
immutable
as $fn$
  select coalesce((
    select count(*)::int
    from jsonb_array_elements(
      case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end
    ) e
    where coalesce(trim(e->>'desc'), '') <> ''
  ), 0);
$fn$;

create or replace function public.resume_diario()
returns trigger
language plpgsql
as $fn$
begin
  new.efetivo_total := public.soma_efetivo(new.efetivo);
  new.servicos_qtd  := public.conta_servicos(new.servicos);
  new.fotos_num     := case
                         when jsonb_typeof(new.fotos) = 'array'
                         then jsonb_array_length(new.fotos)
                         else 0
                       end;
  return new;
end;
$fn$;

drop trigger if exists ao_resumir_diario on public.diarios;
create trigger ao_resumir_diario
  before insert or update on public.diarios
  for each row execute function public.resume_diario();

-- preenche os diários já lançados antes desta mudança
update public.diarios
   set efetivo_total = public.soma_efetivo(efetivo),
       servicos_qtd  = public.conta_servicos(servicos),
       fotos_num      = case when jsonb_typeof(fotos) = 'array'
                             then jsonb_array_length(fotos) else 0 end
 where efetivo_total <> public.soma_efetivo(efetivo)
    or servicos_qtd  <> public.conta_servicos(servicos)
    or fotos_num     <> case when jsonb_typeof(fotos) = 'array'
                             then jsonb_array_length(fotos) else 0 end;

-- o histórico sem filtro ordena por data em todas as obras; sem este índice
-- o Postgres varre a tabela inteira e ordena na memória a cada abertura
create index if not exists diarios_data_idx on public.diarios (data desc);

create or replace function public.toca_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists ao_atualizar_diario on public.diarios;
create trigger ao_atualizar_diario
  before update on public.diarios
  for each row execute function public.toca_atualizado_em();

-- =====================================================================
--  Row Level Security
-- =====================================================================
alter table public.perfis        enable row level security;
alter table public.obras         enable row level security;
alter table public.obra_membros  enable row level security;
alter table public.diarios       enable row level security;

-- função auxiliar: o usuário participa da obra?
create or replace function public.participa_da_obra(p_obra uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.obra_membros m
    where m.obra_id = p_obra and m.user_id = auth.uid()
  );
$$;

create or replace function public.gerencia_a_obra(p_obra uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.obra_membros m
    where m.obra_id = p_obra and m.user_id = auth.uid() and m.papel = 'gestor'
  );
$$;

-- ---------- perfis ----------
drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis
  for select using (
    id = auth.uid()
    or exists (
      select 1 from public.obra_membros a
      join public.obra_membros b on a.obra_id = b.obra_id
      where a.user_id = auth.uid() and b.user_id = perfis.id
    )
  );

drop policy if exists perfis_atualiza on public.perfis;
create policy perfis_atualiza on public.perfis
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------- obras ----------
drop policy if exists obras_leitura on public.obras;
create policy obras_leitura on public.obras
  for select using (public.participa_da_obra(id));

drop policy if exists obras_insere on public.obras;
create policy obras_insere on public.obras
  for insert with check (criado_por = auth.uid());

drop policy if exists obras_atualiza on public.obras;
create policy obras_atualiza on public.obras
  for update using (public.gerencia_a_obra(id)) with check (public.gerencia_a_obra(id));

drop policy if exists obras_apaga on public.obras;
create policy obras_apaga on public.obras
  for delete using (public.gerencia_a_obra(id));

-- ---------- membros ----------
drop policy if exists membros_leitura on public.obra_membros;
create policy membros_leitura on public.obra_membros
  for select using (public.participa_da_obra(obra_id));

-- o primeiro membro (o próprio criador) e os convites do gestor
drop policy if exists membros_insere on public.obra_membros;
create policy membros_insere on public.obra_membros
  for insert with check (
    user_id = auth.uid() or public.gerencia_a_obra(obra_id)
  );

drop policy if exists membros_apaga on public.obra_membros;
create policy membros_apaga on public.obra_membros
  for delete using (
    not public.eh_admin(user_id)
    and (public.gerencia_a_obra(obra_id) or user_id = auth.uid())
  );

-- ---------- diários ----------
drop policy if exists diarios_leitura on public.diarios;
create policy diarios_leitura on public.diarios
  for select using (public.participa_da_obra(obra_id));

drop policy if exists diarios_insere on public.diarios;
create policy diarios_insere on public.diarios
  for insert with check (public.participa_da_obra(obra_id) and autor_id = auth.uid());

drop policy if exists diarios_atualiza on public.diarios;
create policy diarios_atualiza on public.diarios
  for update using (public.participa_da_obra(obra_id)) with check (public.participa_da_obra(obra_id));

drop policy if exists diarios_apaga on public.diarios;
create policy diarios_apaga on public.diarios
  for delete using (public.gerencia_a_obra(obra_id) or autor_id = auth.uid());

-- =====================================================================
--  Anexos (fotos e assinaturas) — bucket privado, um por obra/diário
-- =====================================================================
-- caminho dos arquivos: <obra_id>/<diario_id>/arquivo — a RLS usa o
-- primeiro segmento do caminho para saber a qual obra o arquivo pertence.
insert into storage.buckets (id, name, public)
values ('diario-anexos', 'diario-anexos', false)
on conflict (id) do nothing;

drop policy if exists anexos_leitura on storage.objects;
create policy anexos_leitura on storage.objects
  for select using (
    bucket_id = 'diario-anexos'
    and public.participa_da_obra(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists anexos_insere on storage.objects;
create policy anexos_insere on storage.objects
  for insert with check (
    bucket_id = 'diario-anexos'
    and public.participa_da_obra(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists anexos_atualiza on storage.objects;
create policy anexos_atualiza on storage.objects
  for update using (
    bucket_id = 'diario-anexos'
    and public.participa_da_obra(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists anexos_apaga on storage.objects;
create policy anexos_apaga on storage.objects
  for delete using (
    bucket_id = 'diario-anexos'
    and (
      public.gerencia_a_obra(((storage.foldername(name))[1])::uuid)
      or owner = auth.uid()
    )
  );

-- =====================================================================
--  Funções de aplicação
-- =====================================================================

-- Cria a obra e já matricula quem criou e o gestor padrão, em uma transação só.
create or replace function public.criar_obra(p_nome text)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_id uuid;
  v_admin uuid;
begin
  if auth.uid() is null then
    raise exception 'sem sessão';
  end if;

  insert into public.obras (nome, criado_por)
  values (coalesce(nullif(trim(p_nome), ''), 'Obra sem nome'), auth.uid())
  returning id into v_id;

  insert into public.obra_membros (obra_id, user_id, papel)
  values (v_id, auth.uid(), 'gestor');

  select id into v_admin from auth.users where lower(email) = lower(public.email_admin());
  if v_admin is not null and v_admin <> auth.uid() then
    insert into public.obra_membros (obra_id, user_id, papel)
    values (v_id, v_admin, 'gestor')
    on conflict (obra_id, user_id) do update set papel = 'gestor';
  end if;

  return v_id;
end;
$$;

-- Adiciona um funcionário à obra pelo e-mail dele (ele precisa já ter conta).
create or replace function public.adicionar_membro(p_obra uuid, p_email text, p_papel text default 'campo')
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid;
begin
  if not public.gerencia_a_obra(p_obra) then
    raise exception 'somente o gestor da obra pode adicionar pessoas';
  end if;

  select id into v_user from auth.users where lower(email) = lower(trim(p_email));

  if v_user is null then
    return 'nao_encontrado';
  end if;

  insert into public.obra_membros (obra_id, user_id, papel)
  values (p_obra, v_user, case when p_papel = 'gestor' then 'gestor' else 'campo' end)
  on conflict (obra_id, user_id) do update set papel = excluded.papel;

  return 'ok';
end;
$$;

-- Altera o papel de quem já está na equipe da obra (sem remover e readicionar).
create or replace function public.alterar_papel_membro(p_obra uuid, p_user uuid, p_papel text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.gerencia_a_obra(p_obra) then
    raise exception 'somente o gestor da obra pode alterar papéis';
  end if;

  if public.eh_admin(p_user) then
    raise exception 'o gestor padrão não pode ter o papel alterado';
  end if;

  update public.obra_membros
    set papel = case when p_papel = 'gestor' then 'gestor' else 'campo' end
    where obra_id = p_obra and user_id = p_user;
end;
$$;

revoke all on function public.criar_obra(text) from public;
revoke all on function public.adicionar_membro(uuid, text, text) from public;
revoke all on function public.alterar_papel_membro(uuid, uuid, text) from public;
grant execute on function public.criar_obra(text) to authenticated;
grant execute on function public.adicionar_membro(uuid, text, text) to authenticated;
grant execute on function public.alterar_papel_membro(uuid, uuid, text) to authenticated;

-- =====================================================================
--  Senha provisória: o administrador redefine, o usuário troca ao entrar
-- =====================================================================
-- A marca fica em app_metadata (raw_app_meta_data), que o próprio usuário não
-- consegue alterar pela API — só o banco. O middleware lê a marca e prende a
-- pessoa na tela /trocar-senha até ela escolher uma senha nova.

-- Quando a senha muda com a marca já ligada, foi o usuário quem trocou:
-- a marca sai. resetar_senha liga a variável abaixo para não se autoapagar
-- quando a senha é redefinida duas vezes seguidas.
create or replace function public.limpa_troca_senha()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password
     and coalesce(current_setting('app.resetando_senha', true), '') <> 'on'
     and coalesce(old.raw_app_meta_data->>'trocar_senha', '') = 'true'
     and coalesce(new.raw_app_meta_data->>'trocar_senha', '') = 'true' then
    new.raw_app_meta_data := new.raw_app_meta_data - 'trocar_senha';
  end if;
  return new;
end;
$$;

drop trigger if exists ao_trocar_senha on auth.users;
create trigger ao_trocar_senha
  before update of encrypted_password on auth.users
  for each row execute function public.limpa_troca_senha();

-- Uso, pelo SQL Editor do painel:
--   select public.resetar_senha('fulano@cape.eng.br', '123456');
-- Define a senha provisória, exige a troca no próximo acesso e encerra as
-- sessões abertas da pessoa.
create or replace function public.resetar_senha(p_email text, p_senha text)
returns text
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_user uuid;
begin
  if length(coalesce(p_senha, '')) < 6 then
    raise exception 'a senha provisória precisa de pelo menos 6 caracteres';
  end if;

  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'nenhum usuário com o e-mail %', p_email;
  end if;

  perform set_config('app.resetando_senha', 'on', true);

  update auth.users
    set encrypted_password = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
        raw_app_meta_data  = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"trocar_senha": true}'::jsonb,
        updated_at         = now()
    where id = v_user;

  perform set_config('app.resetando_senha', 'off', true);

  delete from auth.sessions where user_id = v_user;

  return 'ok: senha provisória definida para ' || p_email;
end;
$$;

-- só o dono do banco (SQL Editor) executa; ninguém pelo app
revoke all on function public.resetar_senha(text, text) from public, anon, authenticated;

-- =====================================================================
--  Migração: garante o gestor padrão em contas e obras já existentes
-- =====================================================================
update public.perfis p
set admin = true
from auth.users u
where p.id = u.id and lower(u.email) = lower(public.email_admin());

insert into public.obra_membros (obra_id, user_id, papel)
select o.id, u.id, 'gestor'
from public.obras o
cross join auth.users u
where lower(u.email) = lower(public.email_admin())
on conflict (obra_id, user_id) do update set papel = 'gestor';

-- =====================================================================
--  Manutenção do bucket — diagnóstico de espaço
-- =====================================================================
-- Até a versão com limpeza automática, excluir um diário ou uma obra apagava
-- a linha no Postgres e deixava as fotos no bucket. Estas duas visões mostram
-- o que ficou para trás e onde o espaço está sendo gasto.
--
-- São visões de manutenção: ficam legíveis apenas para o service_role e para
-- o postgres, não para quem usa o app. Consulte pelo SQL Editor do painel.

-- Arquivos cujo diário não existe mais.
create or replace view public.anexos_orfaos as
with arquivos as (
  select
    o.name                                as caminho,
    coalesce((o.metadata->>'size')::bigint, 0) as bytes,
    o.created_at,
    (storage.foldername(o.name))[1]       as obra_txt,
    (storage.foldername(o.name))[2]       as diario_txt
  from storage.objects o
  where o.bucket_id = 'diario-anexos'
  offset 0
)
select caminho, bytes, created_at, obra_txt, diario_txt
from arquivos
-- a comparação é em texto de propósito: o caminho pode não ser um uuid válido
-- e um cast direto derrubaria a consulta inteira
where diario_txt is null
   or not exists (select 1 from public.diarios d where d.id::text = diario_txt);

revoke all on public.anexos_orfaos from anon, authenticated;

-- Quanto cada obra ocupa no bucket.
create or replace view public.espaco_por_obra as
select
  (storage.foldername(o.name))[1]                  as obra_txt,
  count(*)                                         as arquivos,
  sum(coalesce((o.metadata->>'size')::bigint, 0))  as bytes,
  round(sum(coalesce((o.metadata->>'size')::bigint, 0)) / 1048576.0, 1) as mb
from storage.objects o
where o.bucket_id = 'diario-anexos'
group by 1
order by bytes desc;

revoke all on public.espaco_por_obra from anon, authenticated;
