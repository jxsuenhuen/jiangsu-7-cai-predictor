-- Run only as an isolated transaction. Synthetic owners, no changes to auth.users.
begin;
set constraints public.js7_personal_owner_fk deferred;
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaae23bd-84db-4072-ac29-010000000001","role":"authenticated","is_anonymous":false}';
do $test$
declare
  mine uuid := auth.uid();
  other uuid := 'aaae23bd-84db-4072-ac29-010000000002';
  sample text[];
begin
  insert into public.js7_personal_records (owner_id,kind,issue,numbers,recorded_at,draw_date)
    values (mine,'home','01001',array['0118618'],null,null),
           (mine,'draw','01001',array['0000000'],null,'2001-01-05'),
           (mine,'final','01001',array['0000000','0000001'],now(),null)
    on conflict (owner_id,kind,issue) do nothing;
  insert into public.js7_personal_records (owner_id,kind,issue,numbers)
    values (mine,'home','01001',array['9999999'])
    on conflict (owner_id,kind,issue) do nothing;
  if (select count(*) from public.js7_personal_records where owner_id=mine) <> 3
     or (select numbers[1] from public.js7_personal_records where owner_id=mine and kind='home') <> '0118618'
    then raise exception 'deduplication failed'; end if;
  begin
    insert into public.js7_personal_records (owner_id,kind,issue,numbers)
      values (other,'home','01002',array['0118618']);
    raise exception 'foreign insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.js7_personal_records set numbers=array['1234567'] where owner_id=mine;
    raise exception 'update allowed';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.js7_personal_records where owner_id=mine;
    raise exception 'delete allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.js7_personal_records (owner_id,kind,issue,numbers,received_at)
      values (mine,'home','01002',array['0118618'],now());
    raise exception 'received_at spoof allowed';
  exception when insufficient_privilege then null; end;
  foreach sample slice 1 in array array[['118618'],['1234567,1234567'],['abcdefg'],[null]]::text[] loop
    begin
      insert into public.js7_personal_records (owner_id,kind,issue,numbers)
        values (mine,'home','01002',sample);
      raise exception 'bad number accepted';
    exception when check_violation then null; end;
  end loop;
end $test$;
set local request.jwt.claims = '{"sub":"aaae23bd-84db-4072-ac29-010000000002","role":"authenticated"}';
do $test$
begin
  if exists (select 1 from public.js7_personal_records where issue='01001')
    then raise exception 'foreign read allowed'; end if;
  insert into public.js7_personal_records (owner_id,kind,issue,numbers)
    values (auth.uid(),'home','01001',array['1111111']);
end $test$;
set local request.jwt.claims = '{"sub":"aaae23bd-84db-4072-ac29-010000000002","role":"authenticated","is_anonymous":true}';
do $test$
begin
  if exists (select 1 from public.js7_personal_records where issue='01001')
    then raise exception 'anonymous account read allowed'; end if;
  begin
    insert into public.js7_personal_records (owner_id,kind,issue,numbers)
      values (auth.uid(),'home','01002',array['1111111']);
    raise exception 'anonymous account insert allowed';
  exception when insufficient_privilege then null; end;
end $test$;
set local role anon;
do $test$
begin
  begin
    perform 1 from public.js7_personal_records limit 1;
    raise exception 'guest read allowed';
  exception when insufficient_privilege then null; end;
end $test$;
select 'owner isolation, immutable records and validation passed' as result;
rollback;
