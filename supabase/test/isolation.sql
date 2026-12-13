-- Runs as the anon role, the way PostgREST does, with request.headers set per "request".
-- psql -v ON_ERROR_STOP=1 -f prod-before.sql -f ../migrations/…espaces_prives.sql -f isolation.sql
\set QUIET on
insert into private.settings values ('server_key', 'secret-serveur');
create function pg_temp.as_caller(h json) returns void language sql as $$ select set_config('request.headers', h::text, false) $$;
create table pg_temp.k (name text primary key, v text);
grant all on pg_temp.k to anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if not cond then raise exception 'ÉCHEC : %', what; end if; raise notice 'ok : %', what; end $$;
grant execute on all functions in schema pg_temp to anon;

set role anon;

-- Nobody without the server secret can make workspaces.
select pg_temp.as_caller('{}');
do $$ begin perform public.calque_new_workspace('1.2.3.4'); raise exception 'ÉCHEC : création sans le secret serveur'; exception when insufficient_privilege then raise notice 'ok : création refusée sans le secret serveur'; end $$;

-- Two strangers, A and B.
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
insert into pg_temp.k select 'A', public.calque_new_workspace('1.1.1.1');
insert into pg_temp.k select 'B', public.calque_new_workspace('2.2.2.2');

select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A')));
insert into public.projects (id, name, doc) values ('p_aaaaaaaaaa', 'Projet de A', '{}');
insert into public.files (name, kind, mime, data) values ('export-de-a.png', 'export', 'image/png', '\x01');
select pg_temp.ok((select count(*) from public.projects) = 1, 'A ne voit que son projet');
select pg_temp.ok(not exists (select 1 from public.projects where id like 'p_maxancien%'), 'A ne voit pas les projets de Max');

select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='B')));
select pg_temp.ok((select count(*) from public.projects) = 0, 'B ne voit aucun projet');
select pg_temp.ok(not exists (select 1 from public.projects where id = 'p_aaaaaaaaaa'), 'B ne trouve pas le projet de A par son id');
update public.projects set name = 'piraté' where id = 'p_aaaaaaaaaa';
delete from public.projects where id = 'p_aaaaaaaaaa';
delete from public.files where name = 'export-de-a.png';
do $$ begin insert into public.projects (id, name, doc, owner) select 'p_bbbbbbbbbb', 'Glissé chez A', '{}', owner from public.projects limit 1; end $$;
do $$ begin
  insert into public.projects (id, name, doc, owner) values ('p_cccccccccc', 'Glissé chez Max', '{}', (select value::uuid from private.settings where key='owner_workspace'));
  raise exception 'ÉCHEC : B a pu écrire chez Max';
exception when insufficient_privilege then raise notice 'ok : B ne peut pas écrire dans l''espace de Max';
end $$;
select pg_temp.ok((select count(*) from public.files) = 0, 'B ne liste aucun fichier');
-- Exact names still open the file (how <img> and export links work); names are unguessable.
select pg_temp.ok((select count(*) from public.calque_file('export-de-a.png', 'export')) = 1, 'un nom exact ouvre le fichier (lien)');
select pg_temp.ok((select count(*) from public.calque_file('export-de-a.pn', 'export')) = 0, 'un nom approché n''ouvre rien');
-- B cannot reach private tables or server calls.
do $$ begin perform count(*) from private.tokens; raise exception 'ÉCHEC : B lit les clés'; exception when insufficient_privilege then raise notice 'ok : B ne lit pas la table des clés'; end $$;
do $$ begin perform public.calque_oauth_code('x','y','z',null,'1'); raise exception 'ÉCHEC'; exception when insufficient_privilege then raise notice 'ok : B ne peut pas fabriquer de code OAuth'; end $$;

select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A')));
select pg_temp.ok((select name from public.projects where id = 'p_aaaaaaaaaa') = 'Projet de A', 'le projet de A est intact');
select pg_temp.ok((select count(*) from public.files) = 1, 'le fichier de A est intact');

-- A wrong key and no key open nothing.
select pg_temp.as_caller('{"x-calque-key":"cq_faux"}');
select pg_temp.ok((select count(*) from public.projects) = 0 and public.calque_whoami() is null, 'une fausse clé n''ouvre rien');
select pg_temp.as_caller('{}');
select pg_temp.ok((select count(*) from public.projects) = 0, 'sans clé, rien');

-- Max: the old studio password still opens all his old projects.
select pg_temp.as_caller('{"x-studio-key":"ancien-mot-de-passe"}');
select pg_temp.ok((select count(*) from public.projects) = 2, 'Max garde ses 2 anciens projets avec son mot de passe');
select pg_temp.ok((select count(*) from public.files) = 1, 'Max garde son ancien export');
select pg_temp.ok((public.calque_whoami() ->> 'owner')::boolean, 'Max est reconnu comme propriétaire');
insert into public.projects (id, name, doc) values ('p_maxnouveau', 'Nouveau de Max', '{}');
select pg_temp.as_caller('{"x-studio-key":"mauvais"}');
select pg_temp.ok((select count(*) from public.projects) = 0, 'un mauvais mot de passe n''ouvre rien');

-- OAuth: code → tokens (PKCE), refresh rotation.
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
insert into pg_temp.k select 'client', public.calque_oauth_register('Claude', array['https://claude.ai/api/mcp/auth_callback']);
-- verifier "abc…" → S256 challenge
insert into pg_temp.k values ('verifier', 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
insert into pg_temp.k select 'code', public.calque_oauth_code((select v from pg_temp.k where name='client'), 'https://claude.ai/api/mcp/auth_callback',
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', (select v from pg_temp.k where name='B'), '3.3.3.3');
select pg_temp.ok(public.calque_oauth_token((select v from pg_temp.k where name='code'), (select v from pg_temp.k where name='client'), 'https://claude.ai/api/mcp/auth_callback', 'mauvais-verifier') is null, 'PKCE : un mauvais verifier est refusé');
insert into pg_temp.k select 'code2', public.calque_oauth_code((select v from pg_temp.k where name='client'), 'https://claude.ai/api/mcp/auth_callback',
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', (select v from pg_temp.k where name='B'), '3.3.3.3');
insert into pg_temp.k select 'tok', public.calque_oauth_token((select v from pg_temp.k where name='code2'), (select v from pg_temp.k where name='client'), 'https://claude.ai/api/mcp/auth_callback', (select v from pg_temp.k where name='verifier'))::text;
select pg_temp.ok((select v from pg_temp.k where name='tok') is not null, 'PKCE : le bon verifier donne un jeton');
select pg_temp.ok(public.calque_oauth_token((select v from pg_temp.k where name='code2'), (select v from pg_temp.k where name='client'), 'https://claude.ai/api/mcp/auth_callback', (select v from pg_temp.k where name='verifier')) is null, 'un code ne sert qu''une fois');
do $$ begin perform public.calque_oauth_code((select v from pg_temp.k where name='client'), 'https://pirate.example/cb', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', null, '3.3.3.3'); raise exception 'ÉCHEC'; exception when invalid_parameter_value then raise notice 'ok : adresse de retour inconnue refusée'; end $$;

select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='tok')::json->>'access_token'));
select pg_temp.ok((select count(*) from public.projects) = 0 and public.calque_whoami() is not null, 'le jeton de l''IA ouvre l''espace de B, pas celui de A');

select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
insert into pg_temp.k select 'tok2', public.calque_oauth_refresh((select v from pg_temp.k where name='tok')::json->>'refresh_token', (select v from pg_temp.k where name='client'))::text;
select pg_temp.ok((select v from pg_temp.k where name='tok2') is not null, 'le jeton se renouvelle');
select pg_temp.ok(public.calque_oauth_refresh((select v from pg_temp.k where name='tok')::json->>'refresh_token', (select v from pg_temp.k where name='client')) is null, 'l''ancien jeton de renouvellement ne marche plus');

-- Editor links: open the same workspace in a browser.
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A')));
insert into pg_temp.k select 'link', public.calque_new_link();
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
insert into pg_temp.k select 'A2', public.calque_open_link((select v from pg_temp.k where name='link'));
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A2')));
select pg_temp.ok((select count(*) from public.projects) = 1, 'le lien de l''éditeur ouvre l''espace de A');

-- Google: B links Google, later opens a new empty workspace C elsewhere and finds B's projects again.
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='B')));
insert into public.projects (id, name, doc) values ('p_bbbbbbbbb2', 'Projet de B', '{}');
select pg_temp.as_caller(json_build_object('x-calque-server','secret-serveur','x-calque-key', (select v from pg_temp.k where name='B')));
insert into pg_temp.k select 'stateB', public.calque_google_state();
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
insert into pg_temp.k select 'B3', public.calque_google_link((select v from pg_temp.k where name='stateB'), 'google-sub-b', 'b@example.com');
insert into pg_temp.k select 'C', public.calque_new_workspace('4.4.4.4');
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='C')));
insert into public.projects (id, name, doc) values ('p_ccccccccc2', 'Fait sur le téléphone', '{}');
select pg_temp.as_caller(json_build_object('x-calque-server','secret-serveur','x-calque-key', (select v from pg_temp.k where name='C')));
insert into pg_temp.k select 'stateC', public.calque_google_state();
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
select pg_temp.ok(public.calque_google_link((select v from pg_temp.k where name='stateC'), 'google-sub-b', 'b@example.com') is not null, 'Google relie le téléphone');
select pg_temp.ok(public.calque_google_link((select v from pg_temp.k where name='stateC'), 'google-sub-b', 'b@example.com') is null, 'un état Google ne sert qu''une fois');
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='C')));
select pg_temp.ok((select count(*) from public.projects) = 2, 'après Google, le téléphone voit les projets de B et le sien');
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A')));
select pg_temp.ok((select count(*) from public.projects) = 1, 'A ne voit toujours que son projet');
-- A forged state cannot steal B's workspace.
select pg_temp.as_caller('{"x-calque-server":"secret-serveur"}');
select pg_temp.ok(public.calque_google_link('cq_invente', 'google-sub-b', 'b@example.com') is null, 'un faux état Google n''ouvre rien');

-- Quota: 50 MB per workspace.
select pg_temp.as_caller(json_build_object('x-calque-key', (select v from pg_temp.k where name='A')));
do $$ begin
  insert into public.files (name, kind, mime, data) values ('gros.png', 'export', 'image/png', extensions.gen_random_bytes(1024) || repeat('x', 51 * 1024 * 1024)::bytea);
  raise exception 'ÉCHEC : quota';
exception when sqlstate '53400' then raise notice 'ok : quota de 50 Mo par espace';
end $$;

reset role;
select pg_temp.ok((select count(*) from public.projects where owner = (select value::uuid from private.settings where key='owner_workspace')) = 3, 'Max a ses 3 projets, rien de plus');
select pg_temp.ok((select count(*) from private.tokens where hash::text like '%cq_%') = 0, 'les clés ne sont stockées qu''en empreinte');
\echo 'TOUS LES TESTS PASSENT'
