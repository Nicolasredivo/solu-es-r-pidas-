-- Limite de tentativas do login e dos códigos por e-mail (29/11/2026, pedido do dono).
--
-- Uma linha por e-mail e tipo ("login:fulano@x.com", "pedido:...", "codigo:..."). O e-mail entra normalizado
-- (minúsculo, sem espaço nenhum), e conta mesmo quando a conta não existe: assim a resposta não revela quem existe.
--
--   login   5 tentativas em 15 min -> bloqueia 15 min (sem conferir a senha). Login certo apaga a linha.
--   pedido  pedidos de código (criar conta / esqueci a senha, cada tela com a sua conta): no máx. 3 por hora e
--           60 s entre um e outro.
--   codigo  códigos errados: 5 na hora -> bloqueia até fechar a hora. Só zera ao acertar ou depois de 1 hora;
--           pedir código novo NÃO zera.
--
-- A tentativa é contada ANTES de conferir (com a linha travada): 50 pedidos ao mesmo tempo não ganham 50 chutes.
-- Quem chama: os fluxos login, cadastro-iniciar/-verificar/-concluir, solicitar-recuperacao, verificar-codigo e
-- redefinir-senha, pela credencial Postgres "Banco local - n8n_app (cobrancas)".
--
-- CUIDADO: o "Airtable local" lê todas as colunas do banco quando liga; só usar text, integer e timestamptz aqui.
-- Rodar de novo é seguro (if not exists / create or replace).
-- Desbloquear um e-mail na mão:  delete from "Login_Tentativas" where "Email" = 'fulano@x.com';

create table if not exists "Login_Tentativas" (
  id text primary key default novo_id(),
  "Chave" text not null,                 -- tipo || ':' || email
  "Tipo" text not null,                  -- login | pedido | codigo
  "Email" text not null,
  "Falhas" integer not null default 0,   -- tentativas (ou pedidos) dentro da janela
  "Janela_Inicio" timestamptz,
  "Bloqueado_Ate" timestamptz,
  "Ultima_Em" timestamptz,
  "Criado_Em" timestamptz not null default now()
);
create unique index if not exists "Login_Tentativas_Chave" on "Login_Tentativas" ("Chave");
grant select, insert, update, delete on "Login_Tentativas" to n8n_app;

-- p = { acao: tentar_login | login_ok | pedir_codigo | tentar_codigo | codigo_ok, email, fluxo? (só no pedir_codigo) }
-- tentar_*      -> { ok, bloqueado, tentativa? }
-- pedir_codigo  -> { ok, permitido, motivo? (espera | limite) }
-- *_ok          -> { ok }   (apaga a linha: zera o contador)
create or replace function login_limite(p jsonb) returns jsonb
language plpgsql as $$
declare
  acao text := coalesce(p ->> 'acao', '');
  email text := left(lower(regexp_replace(coalesce(p ->> 'email', ''), '\s', '', 'g')), 320);
  agora timestamptz := clock_timestamp();
  tipo text;
  chave text;
  r "Login_Tentativas"%rowtype;
begin
  tipo := case acao when 'tentar_login' then 'login' when 'login_ok' then 'login'
                    when 'pedir_codigo' then 'pedido'
                    when 'tentar_codigo' then 'codigo' when 'codigo_ok' then 'codigo' end;
  if tipo is null then return jsonb_build_object('ok', false, 'erro', 'acao desconhecida'); end if;
  -- Pedidos de código contam separados por tela ("criar" / "esqueci"): quem tenta criar conta com o e-mail que já tem
  -- conta e logo vai em "Esqueci a senha" não fica sem código por causa dos 60 s. Erros de código contam juntos.
  chave := tipo || case when tipo = 'pedido' and coalesce(p ->> 'fluxo', '') ~ '^[a-z]{1,20}$' then '-' || (p ->> 'fluxo') else '' end
           || ':' || email;

  -- Faxina: linha parada há mais de 1 dia e sem bloqueio valendo não serve para nada.
  delete from "Login_Tentativas"
   where coalesce("Ultima_Em", "Criado_Em") < agora - interval '1 day'
     and coalesce("Bloqueado_Ate", '-infinity'::timestamptz) < agora;

  if acao in ('login_ok', 'codigo_ok') then
    delete from "Login_Tentativas" where "Chave" = chave;
    return jsonb_build_object('ok', true);
  end if;

  insert into "Login_Tentativas" ("Chave", "Tipo", "Email", "Falhas", "Janela_Inicio")
  values (chave, tipo, email, 0, agora)
  on conflict ("Chave") do nothing;
  select * into r from "Login_Tentativas" where "Chave" = chave for update;

  if tipo = 'pedido' then
    if r."Janela_Inicio" is null or r."Janela_Inicio" < agora - interval '1 hour' then
      r."Falhas" := 0; r."Janela_Inicio" := agora;
    end if;
    if r."Ultima_Em" is not null and r."Ultima_Em" > agora - interval '60 seconds' then
      update "Login_Tentativas" set "Falhas" = r."Falhas", "Janela_Inicio" = r."Janela_Inicio" where id = r.id;
      return jsonb_build_object('ok', true, 'permitido', false, 'motivo', 'espera');
    end if;
    if r."Falhas" >= 3 then
      update "Login_Tentativas" set "Falhas" = r."Falhas", "Janela_Inicio" = r."Janela_Inicio" where id = r.id;
      return jsonb_build_object('ok', true, 'permitido', false, 'motivo', 'limite');
    end if;
    update "Login_Tentativas" set "Falhas" = r."Falhas" + 1, "Janela_Inicio" = r."Janela_Inicio", "Ultima_Em" = agora where id = r.id;
    return jsonb_build_object('ok', true, 'permitido', true);
  end if;

  -- tentar_login / tentar_codigo
  if r."Bloqueado_Ate" is not null and r."Bloqueado_Ate" > agora then
    return jsonb_build_object('ok', true, 'bloqueado', true);
  end if;
  if r."Bloqueado_Ate" is not null
     or r."Janela_Inicio" is null
     or r."Janela_Inicio" < agora - (case tipo when 'login' then interval '15 minutes' else interval '1 hour' end) then
    r."Falhas" := 0; r."Janela_Inicio" := agora; r."Bloqueado_Ate" := null;
  end if;
  r."Falhas" := r."Falhas" + 1;
  if r."Falhas" >= 5 then
    -- A 5ª ainda é conferida; se errar, as próximas ficam bloqueadas (se acertar, o *_ok apaga a linha).
    r."Bloqueado_Ate" := case tipo when 'login' then agora + interval '15 minutes' else r."Janela_Inicio" + interval '1 hour' end;
  end if;
  update "Login_Tentativas"
     set "Falhas" = r."Falhas", "Janela_Inicio" = r."Janela_Inicio", "Bloqueado_Ate" = r."Bloqueado_Ate", "Ultima_Em" = agora
   where id = r.id;
  return jsonb_build_object('ok', true, 'bloqueado', false, 'tentativa', r."Falhas");
end $$;

grant execute on function login_limite(jsonb) to n8n_app;
