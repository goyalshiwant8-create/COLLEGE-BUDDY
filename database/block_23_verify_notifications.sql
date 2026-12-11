-- ============================================================
-- College Buddy — Block 23: Smart Notification System Verification
-- Run AFTER block_22_smart_notifications.sql.
--
-- Read-only checks first, then trigger tests that are executed inside
-- exception-guarded subtransactions and rolled back. No live data is kept.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tables + RLS state
-- ------------------------------------------------------------
select
    c.relname                         as table_name,
    c.relrowsecurity                  as rls_enabled,
    c.relforcerowsecurity             as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('notifications', 'announcements')
order by c.relname;

-- ------------------------------------------------------------
-- 2. Policies
-- ------------------------------------------------------------
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('notifications', 'announcements')
order by tablename, cmd, policyname;

-- ------------------------------------------------------------
-- 3. Indexes (including the dedupe unique index)
-- ------------------------------------------------------------
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('notifications', 'announcements')
order by tablename, indexname;

-- ------------------------------------------------------------
-- 4. Table / column privileges
--    Expect: authenticated can SELECT + DELETE, can UPDATE only
--    (is_read, read_at), and has no INSERT privilege. anon has nothing.
-- ------------------------------------------------------------
select
    grantee,
    table_name,
    string_agg(distinct privilege_type, ', ' order by privilege_type) as table_privileges
from information_schema.table_privileges
where table_schema = 'public'
  and table_name in ('notifications', 'announcements')
  and grantee in ('anon', 'authenticated')
group by grantee, table_name
order by table_name, grantee;

select
    grantee,
    table_name,
    column_name,
    privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and table_name = 'notifications'
  and grantee in ('anon', 'authenticated')
order by grantee, column_name, privilege_type;

-- ------------------------------------------------------------
-- 5. Triggers
-- ------------------------------------------------------------
select
    c.relname   as table_name,
    t.tgname    as trigger_name,
    p.proname   as function_name,
    t.tgenabled as enabled
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
where n.nspname = 'public'
  and c.relname in (
      'assignments', 'notes', 'marks', 'attendance_records',
      'feedback', 'profiles', 'announcements'
  )
  and t.tgname like 'cb\_%' escape '\'
order by c.relname, t.tgname;

-- ------------------------------------------------------------
-- 6. SECURITY DEFINER trigger functions + locked search_path
-- ------------------------------------------------------------
select
    p.proname,
    p.prosecdef as security_definer,
    p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
      'cb_insert_notification',
      'cb_notify_assignment_published',
      'cb_notify_note_uploaded',
      'cb_notify_marks_changed',
      'cb_notify_attendance_changed',
      'cb_notify_low_attendance',
      'cb_notify_feedback_created',
      'cb_notify_profile_activity',
      'cb_notify_announcement_published',
      'enqueue_deadline_notifications'
  )
order by p.proname;

-- ------------------------------------------------------------
-- 7. Internal function EXECUTE privileges
--    These functions must not be callable through PostgREST RPC.
--    Supabase legacy defaults may grant EXECUTE directly to anon
--    and authenticated, not only through PUBLIC.
-- ------------------------------------------------------------
with expected(name, signature) as (
    values
        ('cb_insert_notification', 'public.cb_insert_notification(uuid,text,text,text,text,text,text,jsonb,text)'),
        ('cb_notify_assignment_published', 'public.cb_notify_assignment_published()'),
        ('cb_notify_note_uploaded', 'public.cb_notify_note_uploaded()'),
        ('cb_notify_marks_changed', 'public.cb_notify_marks_changed()'),
        ('cb_notify_attendance_changed', 'public.cb_notify_attendance_changed()'),
        ('cb_notify_low_attendance', 'public.cb_notify_low_attendance(uuid,uuid)'),
        ('cb_notify_feedback_created', 'public.cb_notify_feedback_created()'),
        ('cb_notify_profile_activity', 'public.cb_notify_profile_activity()'),
        ('cb_notify_announcement_published', 'public.cb_notify_announcement_published()'),
        ('enqueue_deadline_notifications', 'public.enqueue_deadline_notifications()')
),
resolved as (
    select e.name, e.signature, to_regprocedure(e.signature) as function_oid
    from expected e
)
select
    r.name,
    r.function_oid is not null as function_exists,
    case
        when r.function_oid is null then null
        else exists (
            select 1
            from pg_proc p
            cross join lateral aclexplode(
                coalesce(p.proacl, acldefault('f', p.proowner))
            ) a
            where p.oid = r.function_oid
              and a.grantee = 0
              and a.privilege_type = 'EXECUTE'
        )
    end as public_execute,
    case
        when r.function_oid is null then null
        else has_function_privilege('anon', r.function_oid, 'EXECUTE')
    end as anon_execute,
    case
        when r.function_oid is null then null
        else has_function_privilege('authenticated', r.function_oid, 'EXECUTE')
    end as authenticated_execute
from resolved r
order by r.name;

do $$
declare
    v_fn       record;
    v_oid      oid;
    v_public   boolean;
    v_anon     boolean;
    v_auth     boolean;
    v_failures text := '';
begin
    for v_fn in
        select *
        from (values
            ('public.cb_insert_notification(uuid,text,text,text,text,text,text,jsonb,text)'),
            ('public.cb_notify_assignment_published()'),
            ('public.cb_notify_note_uploaded()'),
            ('public.cb_notify_marks_changed()'),
            ('public.cb_notify_attendance_changed()'),
            ('public.cb_notify_low_attendance(uuid,uuid)'),
            ('public.cb_notify_feedback_created()'),
            ('public.cb_notify_profile_activity()'),
            ('public.cb_notify_announcement_published()'),
            ('public.enqueue_deadline_notifications()')
        ) as t(signature)
    loop
        v_oid := to_regprocedure(v_fn.signature);

        if v_oid is null then
            v_failures := v_failures || v_fn.signature || ' (missing); ';
            continue;
        end if;

        select exists (
            select 1
            from pg_proc p
            cross join lateral aclexplode(
                coalesce(p.proacl, acldefault('f', p.proowner))
            ) a
            where p.oid = v_oid
              and a.grantee = 0
              and a.privilege_type = 'EXECUTE'
        ) into v_public;

        v_anon := has_function_privilege('anon', v_oid, 'EXECUTE');
        v_auth := has_function_privilege('authenticated', v_oid, 'EXECUTE');

        if v_public or v_anon or v_auth then
            v_failures := v_failures || format(
                '%s (public=%s, anon=%s, authenticated=%s) ',
                v_fn.signature, v_public, v_anon, v_auth
            );
        end if;
    end loop;

    if v_failures <> '' then
        raise exception 'Function EXECUTE ACL verification FAILED: %', v_failures;
    end if;

    raise notice 'Function EXECUTE ACL verification PASSED (PUBLIC/anon/authenticated denied).';
end $$;

-- ------------------------------------------------------------
-- 8. Realtime publication membership
-- ------------------------------------------------------------
select
    schemaname,
    tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
  and schemaname = 'public'
  and tablename = 'notifications';

-- ------------------------------------------------------------
-- 9. Reminder cron job (pg_cron may be unavailable)
-- ------------------------------------------------------------
do $$
declare
    v_job record;
    v_found boolean := false;
begin
    if to_regclass('cron.job') is null then
        raise notice 'pg_cron is not enabled; skipping cron job verification.';
        return;
    end if;

    for v_job in
        select jobid, schedule, command, active
        from cron.job
        where jobname = 'cb-deadline-reminders'
    loop
        v_found := true;
        raise notice 'Reminder job: id=%, schedule=%, active=%, command=%',
            v_job.jobid, v_job.schedule, v_job.active, v_job.command;
    end loop;

    if not v_found then
        raise notice 'Reminder job cb-deadline-reminders is NOT scheduled.';
    end if;
end $$;

-- ------------------------------------------------------------
-- 10. Dedupe smoke test (rolled back)
-- ------------------------------------------------------------
do $$
declare
    v_profile uuid;
    v_count   integer;
begin
    select id into v_profile from public.profiles order by created_at limit 1;

    if v_profile is null then
        raise notice 'Dedupe test skipped: no profiles exist yet.';
        return;
    end if;

    begin
        perform public.cb_insert_notification(
            v_profile,
            'system',
            'Verification notification',
            'This row is rolled back.',
            'notifications',
            'verification',
            'dedupe-test',
            '{}'::jsonb,
            'verify:dedupe:test'
        );
        perform public.cb_insert_notification(
            v_profile,
            'system',
            'Verification notification (duplicate attempt)',
            'This row must not create a second notification.',
            'notifications',
            'verification',
            'dedupe-test',
            '{}'::jsonb,
            'verify:dedupe:test'
        );

        select count(*) into v_count
        from public.notifications
        where dedupe_key = 'verify:dedupe:test';

        if v_count <> 1 then
            raise exception 'Dedupe test FAILED: expected 1 row, found %', v_count;
        end if;

        raise exception using errcode = 'P0001', message = 'CB_VERIFY_ROLLBACK';
    exception when others then
        if sqlerrm <> 'CB_VERIFY_ROLLBACK' then
            raise;
        end if;
    end;

    raise notice 'Dedupe test PASSED (changes rolled back).';
end $$;

-- ------------------------------------------------------------
-- 11. Announcement fan-out test (rolled back)
-- ------------------------------------------------------------
do $$
declare
    v_announcement uuid;
    v_created      integer;
    v_expected     integer;
begin
    begin
        insert into public.announcements (
            title, body, category, audience, is_published
        )
        values (
            'Verification announcement',
            'This announcement is rolled back.',
            'academic',
            'student',
            true
        )
        returning id into v_announcement;

        select count(*) into v_created
        from public.notifications
        where entity_id = v_announcement::text
          and entity_type = 'announcement';

        select count(*) into v_expected
        from public.profiles
        where role = 'student';

        if v_created <> v_expected then
            raise exception
                'Announcement fan-out FAILED: expected % student notifications, found %',
                v_expected, v_created;
        end if;

        raise exception using errcode = 'P0001', message = 'CB_VERIFY_ROLLBACK';
    exception when others then
        if sqlerrm <> 'CB_VERIFY_ROLLBACK' then
            raise;
        end if;
    end;

    raise notice 'Announcement fan-out test PASSED (changes rolled back).';
end $$;

-- ------------------------------------------------------------
-- 12. Deadline generator smoke test (rolled back)
--    Safe to call even with no eligible assignments/announcements.
-- ------------------------------------------------------------
do $$
declare
    v_inserted integer;
begin
    begin
        v_inserted := public.enqueue_deadline_notifications();
        raise notice 'enqueue_deadline_notifications() returned % (rolled back).', v_inserted;
        raise exception using errcode = 'P0001', message = 'CB_VERIFY_ROLLBACK';
    exception when others then
        if sqlerrm <> 'CB_VERIFY_ROLLBACK' then
            raise;
        end if;
    end;
end $$;
