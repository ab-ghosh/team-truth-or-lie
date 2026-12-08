-- Run once in the SQL Editor of a new Supabase project.
begin;
create schema team_game;
revoke all on schema team_game from public, anon, authenticated;
create table team_game.rooms (
  id uuid primary key default gen_random_uuid(), host uuid not null,
  phase text not null default 'submit' check (phase in ('submit','vote','reveal'))
);
create table team_game.players (
  id integer generated always as identity primary key,
  room uuid not null references team_game.rooms on delete cascade,
  account uuid not null, name text not null, a text not null, b text not null,
  lie text not null check (lie in ('A','B')), unique (room, account)
);
create unique index distinct_room_names on team_game.players(room, lower(name));
create table team_game.votes (
  voter integer references team_game.players on delete cascade,
  target integer references team_game.players on delete cascade,
  pick text not null check (pick in ('A','B')), primary key(voter,target), check(voter <> target)
);
create index votes_by_target on team_game.votes(target);

-- Private tables; only this authenticated API can access them from the website.
create function public.team_round(op text, room_id uuid default null, data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); r team_game.rooms; me integer; target_id integer;
  nickname text := btrim(data->>'name'); truth text := btrim(data->>'truth');
  fib text := btrim(data->>'lie'); swap boolean := random() < 0.5;
  cards jsonb;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if op = 'create' then
    insert into team_game.rooms(host) values(uid) returning * into r;
    return jsonb_build_object('id',r.id);
  end if;
  if op = 'state' then
    select * into r from team_game.rooms where id=room_id for share;
  else
    select * into r from team_game.rooms where id=room_id for update;
  end if;
  if not found then raise exception 'Room not found. Check the invitation link.'; end if;
  select id into me from team_game.players where room=room_id and account=uid;
  if op = 'submit' then
    if r.phase <> 'submit' then raise exception 'Submissions are closed.'; end if;
    if me is not null then raise exception 'You have already submitted.'; end if;
    if coalesce(length(nickname),0) not between 1 and 40 or
       coalesce(length(truth),0) not between 1 and 240 or
       coalesce(length(fib),0) not between 1 and 240 or lower(truth)=lower(fib) then
      raise exception 'Enter a name and two different statements within the length limits.';
    end if;
    begin
      insert into team_game.players(room, account, name, a, b, lie) values
        (room_id, uid, nickname, case when swap then fib else truth end,
         case when swap then truth else fib end, case when swap then 'A' else 'B' end);
    exception when unique_violation then raise exception 'That name is taken. Please choose another.';
    end;
  elsif op in ('vote','reveal') then
    if uid <> r.host then raise exception 'Only the host can change phases.'; end if;
    if op='vote' and r.phase='submit' then
      if (select count(*) from team_game.players where room=room_id)<2 then raise exception 'At least two people must submit first.'; end if;
    elsif not (op='reveal' and r.phase='vote') then raise exception 'This phase is already closed.';
    end if;
    update team_game.rooms set phase=op where id=room_id;
  elsif op = 'pick' then
    target_id := (data->>'target')::integer;
    if r.phase <> 'vote' or me is null or me=target_id or
       not exists(select 1 from team_game.players where id=target_id and room=room_id) or
       coalesce(data->>'pick','') not in ('A','B') then raise exception 'This vote is not allowed.'; end if;
    insert into team_game.votes(voter,target,pick) values(me,target_id,data->>'pick')
      on conflict(voter,target) do update set pick=excluded.pick;
  elsif op='state' then
    if me is not null or uid=r.host then
      select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) ||
        case when r.phase='submit' then '{}'::jsonb else jsonb_build_object(
          'A',p.a,'B',p.b,'myPick',(select v.pick from team_game.votes v where v.voter=me and v.target=p.id),
          'total',(select count(*) from team_game.votes v where v.target=p.id)) end ||
        case when r.phase<>'reveal' then '{}'::jsonb else jsonb_build_object('lie',p.lie,'votes',
          coalesce((select jsonb_agg(jsonb_build_object('name',s.name,'pick',v.pick) order by s.name)
            from team_game.votes v join team_game.players s on s.id=v.voter where v.target=p.id),'[]'::jsonb)) end
        order by p.id) into cards from team_game.players p where p.room=room_id;
    end if;
    return jsonb_build_object('phase',r.phase,'host',uid=r.host,'me',me,'players',coalesce(cards,'[]'));
  else raise exception 'Unknown action.';
  end if;
  return '{}'::jsonb;
end $$;
revoke all on function public.team_round(text,uuid,jsonb) from public, anon;
grant execute on function public.team_round(text,uuid,jsonb) to authenticated;
commit;
