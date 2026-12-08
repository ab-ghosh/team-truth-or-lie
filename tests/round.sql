-- Disposable local PostgreSQL database ONLY. Simulate the auth roles/UID Supabase provides.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
\ir ../database.sql
set role authenticated;
do $$
declare h uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); rid uuid; s jsonb; other_id int;
begin
  perform set_config('test.uid',h::text,true);
  rid:=(public.team_round('create')->>'id')::uuid;
  perform public.team_round('submit',rid,'{"name":"Pat","truth":"One","lie":"Two"}');
  perform set_config('test.uid',guest::text,true);
  perform public.team_round('submit',rid,'{"name":"Sam","truth":"Three","lie":"Four"}');
  begin
    perform public.team_round('vote',rid); raise exception 'guest changed phase';
  exception when others then if sqlerrm <> 'Only the host can change phases.' then raise; end if; end;
  s:=public.team_round('state',rid); other_id:=(s->>'me')::int;
  assert not (s->'players'->0 ? 'A');
  perform set_config('test.uid',h::text,true);
  perform public.team_round('vote',rid);
  perform public.team_round('pick',rid,jsonb_build_object('target',other_id,'pick','B'));
  perform public.team_round('pick',rid,jsonb_build_object('target',other_id,'pick','A'));
  s:=public.team_round('state',rid)->'players'->1;
  assert s->>'total'='1' and not (s ? 'lie') and not (s ? 'votes');
  perform public.team_round('reveal',rid);
  s:=public.team_round('state',rid)->'players'->1;
  assert s->>(s->>'lie')='Four' and s->'votes'->0->>'name'='Pat' and s->'votes'->0->>'pick'='A';
  begin
    perform public.team_round('pick',rid,jsonb_build_object('target',other_id,'pick','B')); raise exception 'late vote';
  exception when others then if sqlerrm <> 'This vote is not allowed.' then raise; end if; end;
end $$;
