-- ============================================================
-- College Buddy — Block 22: Smart Notification System
-- Adds: notifications, announcements, RLS, trigger fan-out,
--       Supabase Realtime publication, and deadline reminders.
--
-- Safe to re-run: tables use IF NOT EXISTS, policies/triggers are
-- dropped and recreated, and helper functions are CREATE OR REPLACE.
--
-- Source tables are never modified by this block except for adding
-- additive notification triggers. Existing RLS is left untouched.
-- ============================================================

-- pg_cron powers upcoming exam / deadline reminders. Supabase includes it,
-- but the extension may need to be enabled from the dashboard first.
do $$
begin
    if not exists (select 1 from pg_extension where extname = 'pg_cron') then
        begin
            create extension pg_cron;
        exception when others then
            raise notice 'pg_cron unavailable (%); continuing without scheduled reminders.', sqlerrm;
        end;
    end if;
end $$;

-- ------------------------------------------------------------
-- 1. notifications
-- ------------------------------------------------------------
create table if not exists public.notifications (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null references public.profiles(id) on delete cascade,
    type        text not null
                    check (type in (
                        'assignment', 'notes', 'marks', 'attendance',
                        'attendance_low', 'announcement', 'exam', 'deadline',
                        'feedback', 'account', 'system', 'platform'
                    )),
    title       text not null,
    message     text not null default '',
    link_view   text,
    entity_type text,
    entity_id   text,
    metadata    jsonb not null default '{}'::jsonb,
    is_read     boolean not null default false,
    read_at     timestamptz,
    dedupe_key  text,
    created_at  timestamptz not null default now()
);

create index if not exists idx_notifications_user_created
    on public.notifications(user_id, created_at desc);

create index if not exists idx_notifications_user_unread
    on public.notifications(user_id, created_at desc)
    where is_read = false;

create index if not exists idx_notifications_created
    on public.notifications(created_at desc);

-- Realtime UPDATE/DELETE payloads include the full row so the client's
-- user_id filter can match. RLS still controls what each subscriber sees.
alter table public.notifications replica identity full;

-- One notification per recipient per event. NULL dedupe keys remain allowed.
create unique index if not exists idx_notifications_user_dedupe
    on public.notifications(user_id, dedupe_key)
    where dedupe_key is not null;

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own_or_admin" on public.notifications;
drop policy if exists "notifications_update_own_read" on public.notifications;
drop policy if exists "notifications_delete_own_or_admin" on public.notifications;

create policy "notifications_select_own_or_admin"
    on public.notifications for select
    to authenticated
    using (
        user_id = auth.uid()
        or public.get_my_role() = 'admin'
    );

create policy "notifications_update_own_read"
    on public.notifications for update
    to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create policy "notifications_delete_own_or_admin"
    on public.notifications for delete
    to authenticated
    using (
        user_id = auth.uid()
        or public.get_my_role() = 'admin'
    );

-- There is intentionally NO insert policy for authenticated users.
-- Only SECURITY DEFINER trigger functions may create notifications.

revoke all on table public.notifications from anon;
revoke all on table public.notifications from authenticated;

grant select, delete on table public.notifications to authenticated;
grant update (is_read, read_at) on table public.notifications to authenticated;

-- ------------------------------------------------------------
-- 2. announcements (source for college announcements/exams/deadlines)
-- ------------------------------------------------------------
create table if not exists public.announcements (
    id           uuid primary key default gen_random_uuid(),
    title        text not null,
    body         text not null default '',
    category     text not null default 'general'
                     check (category in ('general', 'academic', 'exam', 'deadline', 'instruction', 'platform')),
    audience     text not null default 'all'
                     check (audience in ('all', 'student', 'faculty')),
    event_at     timestamptz,
    is_published boolean not null default true,
    published_by uuid references public.profiles(id) on delete set null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

create index if not exists idx_announcements_published
    on public.announcements(is_published, created_at desc);

create index if not exists idx_announcements_event
    on public.announcements(event_at)
    where event_at is not null;

drop trigger if exists announcements_updated_at on public.announcements;
create trigger announcements_updated_at
    before update on public.announcements
    for each row execute function public.set_updated_at();

alter table public.announcements enable row level security;

drop policy if exists "announcements_select_audience" on public.announcements;
drop policy if exists "announcements_insert_admin" on public.announcements;
drop policy if exists "announcements_update_admin" on public.announcements;
drop policy if exists "announcements_delete_admin" on public.announcements;

create policy "announcements_select_audience"
    on public.announcements for select
    to authenticated
    using (
        public.get_my_role() = 'admin'
        or (
            is_published = true
            and (
                audience = 'all'
                or (audience = 'student' and public.get_my_role() = 'student')
                or (audience = 'faculty' and public.get_my_role() = 'faculty')
            )
        )
    );

create policy "announcements_insert_admin"
    on public.announcements for insert
    to authenticated
    with check (
        public.get_my_role() = 'admin'
        and published_by = auth.uid()
    );

create policy "announcements_update_admin"
    on public.announcements for update
    to authenticated
    using (public.get_my_role() = 'admin')
    with check (public.get_my_role() = 'admin');

create policy "announcements_delete_admin"
    on public.announcements for delete
    to authenticated
    using (public.get_my_role() = 'admin');

revoke all on table public.announcements from anon;
revoke all on table public.announcements from authenticated;
grant select, insert, update, delete on table public.announcements to authenticated;

-- ------------------------------------------------------------
-- 3. Internal helper: insert one notification idempotently
-- ------------------------------------------------------------
create or replace function public.cb_insert_notification(
    p_user_id     uuid,
    p_type        text,
    p_title       text,
    p_message     text,
    p_link_view   text default null,
    p_entity_type text default null,
    p_entity_id   text default null,
    p_metadata    jsonb default '{}'::jsonb,
    p_dedupe_key  text default null
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
    insert into public.notifications (
        user_id, type, title, message, link_view,
        entity_type, entity_id, metadata, dedupe_key
    )
    values (
        p_user_id, p_type, p_title, p_message, p_link_view,
        p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb), p_dedupe_key
    )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
$$;

-- ------------------------------------------------------------
-- 4. Assignment published -> students in the class + admins
-- ------------------------------------------------------------
create or replace function public.cb_notify_assignment_published()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_subject  text;
    v_faculty  text;
    v_admin    record;
    v_due_text text;
begin
    if TG_OP = 'INSERT' then
        if NEW.status is distinct from 'published' then
            return NEW;
        end if;
    else
        if NEW.status is distinct from 'published'
           or OLD.status is not distinct from 'published' then
            return NEW;
        end if;
    end if;

    select name into v_subject from public.subjects where id = NEW.subject_id;
    select full_name into v_faculty from public.profiles where id = NEW.created_by;

    v_due_text := case
        when NEW.due_date is not null
            then ' due ' || to_char(NEW.due_date at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH24:MI')
        else ''
    end;

    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    select
        se.student_id,
        'assignment',
        'New assignment published',
        format('"%s" was published for %s%s.', NEW.title, coalesce(v_subject, 'your class'), v_due_text),
        'assignments',
        'assignment',
        NEW.id::text,
        jsonb_build_object(
            'assignment_id', NEW.id,
            'subject', v_subject,
            'due_date', NEW.due_date
        ),
        'assignment:' || NEW.id::text || ':published'
    from public.student_enrollments se
    where se.class_id = NEW.class_id
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    for v_admin in select id from public.profiles where role = 'admin' loop
        perform public.cb_insert_notification(
            v_admin.id,
            'system',
            'New assignment published',
            format('%s published "%s" for %s.', coalesce(v_faculty, 'Faculty'), NEW.title, coalesce(v_subject, 'a subject')),
            'notifications',
            'assignment',
            NEW.id::text,
            jsonb_build_object('assignment_id', NEW.id, 'subject', v_subject),
            'admin_assignment:' || NEW.id::text
        );
    end loop;

    return NEW;
exception when others then
    raise warning 'cb_notify_assignment_published failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_assignments_notify on public.assignments;
create trigger cb_assignments_notify
    after insert or update on public.assignments
    for each row execute function public.cb_notify_assignment_published();

-- ------------------------------------------------------------
-- 5. New notes -> enrolled students + admins
-- ------------------------------------------------------------
create or replace function public.cb_notify_note_uploaded()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_subject text;
    v_class   uuid;
    v_faculty text;
    v_admin   record;
begin
    if TG_OP <> 'INSERT' then
        return NEW;
    end if;

    select name, class_id into v_subject, v_class
    from public.subjects
    where id = NEW.subject_id;

    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    select
        se.student_id,
        'notes',
        'New notes uploaded',
        format('"%s" was uploaded for %s.', NEW.title, coalesce(v_subject, 'your subject')),
        'notes',
        'note',
        NEW.id::text,
        jsonb_build_object('note_id', NEW.id, 'subject', v_subject),
        'note:' || NEW.id::text
    from public.student_enrollments se
    where se.class_id = v_class
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    select full_name into v_faculty from public.profiles where id = NEW.uploaded_by;

    for v_admin in select id from public.profiles where role = 'admin' loop
        perform public.cb_insert_notification(
            v_admin.id,
            'system',
            'New course material uploaded',
            format('%s uploaded "%s" for %s.', coalesce(v_faculty, 'Faculty'), NEW.title, coalesce(v_subject, 'a subject')),
            'notifications',
            'note',
            NEW.id::text,
            jsonb_build_object('note_id', NEW.id, 'subject', v_subject),
            'admin_note:' || NEW.id::text
        );
    end loop;

    return NEW;
exception when others then
    raise warning 'cb_notify_note_uploaded failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_notes_notify on public.notes;
create trigger cb_notes_notify
    after insert on public.notes
    for each row execute function public.cb_notify_note_uploaded();

-- ------------------------------------------------------------
-- 6. Marks changed -> the student (one per exam/type/day)
-- ------------------------------------------------------------
create or replace function public.cb_notify_marks_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_subject text;
    v_message text;
begin
    if TG_OP = 'UPDATE'
       and NEW.marks_obtained is not distinct from OLD.marks_obtained
       and NEW.max_marks is not distinct from OLD.max_marks
       and NEW.remarks is not distinct from OLD.remarks then
        return NEW;
    end if;

    select name into v_subject from public.subjects where id = NEW.subject_id;

    v_message := format(
        '%s marks for %s are now %s/%s.',
        NEW.exam_type,
        coalesce(v_subject, 'your subject'),
        trim(to_char(NEW.marks_obtained, 'FM9999990.00')),
        trim(to_char(NEW.max_marks, 'FM9999990.00'))
    );

    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    values (
        NEW.student_id,
        'marks',
        case when TG_OP = 'INSERT' then 'Marks published' else 'Marks updated' end,
        v_message,
        'marks',
        'marks',
        NEW.id::text,
        jsonb_build_object(
            'mark_id', NEW.id,
            'subject', v_subject,
            'exam_type', NEW.exam_type,
            'marks_obtained', NEW.marks_obtained,
            'max_marks', NEW.max_marks
        ),
        'marks:' || NEW.student_id::text || ':' || NEW.subject_id::text || ':' ||
            NEW.exam_type || ':' || to_char(now(), 'YYYY-MM-DD')
    )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do update
        set title = excluded.title,
            message = excluded.message,
            metadata = excluded.metadata,
            is_read = false,
            read_at = null,
            created_at = now();

    return NEW;
exception when others then
    raise warning 'cb_notify_marks_changed failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_marks_notify on public.marks;
create trigger cb_marks_notify
    after insert or update on public.marks
    for each row execute function public.cb_notify_marks_changed();

-- ------------------------------------------------------------
-- 7. Attendance changed -> student + low-attendance alert
-- ------------------------------------------------------------
create or replace function public.cb_notify_low_attendance(
    p_student_id uuid,
    p_subject_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_total    integer;
    v_attended integer;
    v_pct      numeric;
    v_subject  text;
begin
    select count(*), count(*) filter (where status in ('present', 'late'))
      into v_total, v_attended
    from public.attendance_records
    where student_id = p_student_id
      and subject_id = p_subject_id;

    if v_total = 0 then
        return;
    end if;

    v_pct := round((v_attended::numeric / v_total::numeric) * 100, 1);
    if v_pct >= 75 then
        return;
    end if;

    select name into v_subject from public.subjects where id = p_subject_id;

    perform public.cb_insert_notification(
        p_student_id,
        'attendance_low',
        'Attendance below 75%',
        format(
            'Your attendance in %s is %s%%. Attend upcoming lectures to recover the 75%% requirement.',
            coalesce(v_subject, 'a subject'),
            trim(to_char(v_pct, 'FM999990.0'))
        ),
        'attendance',
        'subject',
        p_subject_id::text,
        jsonb_build_object(
            'subject_id', p_subject_id,
            'subject', v_subject,
            'percentage', v_pct,
            'attended', v_attended,
            'total', v_total
        ),
        'low_attendance:' || p_student_id::text || ':' || p_subject_id::text || ':' ||
            to_char(now(), 'YYYY-MM')
    );
exception when others then
    raise warning 'cb_notify_low_attendance failed: %', sqlerrm;
end;
$$;

create or replace function public.cb_notify_attendance_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_subject text;
begin
    if TG_OP = 'UPDATE'
       and NEW.status is not distinct from OLD.status
       and NEW.date is not distinct from OLD.date then
        return NEW;
    end if;

    select name into v_subject from public.subjects where id = NEW.subject_id;

    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    values (
        NEW.student_id,
        'attendance',
        'Attendance updated',
        format(
            'You were marked %s in %s on %s.',
            NEW.status,
            coalesce(v_subject, 'a subject'),
            to_char(NEW.date, 'DD Mon YYYY')
        ),
        'attendance',
        'attendance_record',
        NEW.id::text,
        jsonb_build_object(
            'attendance_id', NEW.id,
            'subject', v_subject,
            'date', NEW.date,
            'status', NEW.status
        ),
        'attendance:' || NEW.id::text
    )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do update
        set title = excluded.title,
            message = excluded.message,
            metadata = excluded.metadata,
            is_read = false,
            read_at = null,
            created_at = now();

    perform public.cb_notify_low_attendance(NEW.student_id, NEW.subject_id);

    return NEW;
exception when others then
    raise warning 'cb_notify_attendance_changed failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_attendance_notify on public.attendance_records;
create trigger cb_attendance_notify
    after insert or update on public.attendance_records
    for each row execute function public.cb_notify_attendance_changed();

-- ------------------------------------------------------------
-- 8. Feedback inserted (including anonymous) -> admins
-- ------------------------------------------------------------
create or replace function public.cb_notify_feedback_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin    record;
    v_name     text;
    v_rating   text;
    v_category text;
begin
    if TG_OP <> 'INSERT' then
        return NEW;
    end if;

    v_name := coalesce(
        to_jsonb(NEW) ->> 'student_name',
        to_jsonb(NEW) ->> 'name',
        'A campus visitor'
    );
    v_rating := coalesce(to_jsonb(NEW) ->> 'rating', '0');
    v_category := coalesce(
        to_jsonb(NEW) ->> 'feature',
        to_jsonb(NEW) ->> 'category',
        'General'
    );

    for v_admin in select id from public.profiles where role = 'admin' loop
        perform public.cb_insert_notification(
            v_admin.id,
            'feedback',
            'New feedback received',
            format('%s rated %s/5 for %s.', v_name, v_rating, v_category),
            'feedback-manager',
            'feedback',
            NEW.id::text,
            jsonb_build_object(
                'feedback_id', NEW.id,
                'rating', v_rating,
                'category', v_category
            ),
            'feedback:' || NEW.id::text
        );
    end loop;

    return NEW;
exception when others then
    raise warning 'cb_notify_feedback_created failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_feedback_notify on public.feedback;
create trigger cb_feedback_notify
    after insert on public.feedback
    for each row execute function public.cb_notify_feedback_created();

-- ------------------------------------------------------------
-- 9. Account activity -> admins
--    Coalesces "new student" + immediate faculty promotion into one alert.
-- ------------------------------------------------------------
create or replace function public.cb_notify_profile_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin record;
    v_message text;
begin
    if TG_OP = 'INSERT' then
        if NEW.role not in ('student', 'faculty') then
            return NEW;
        end if;

        v_message := format(
            '%s (%s) joined as %s.',
            coalesce(nullif(NEW.full_name, ''), 'New campus user'),
            coalesce(nullif(NEW.erp_id, ''), 'no ERP'),
            NEW.role
        );

        for v_admin in select id from public.profiles where role = 'admin' loop
            perform public.cb_insert_notification(
                v_admin.id,
                'account',
                format('New %s account', NEW.role),
                v_message,
                'user-directory',
                'profile',
                NEW.id::text,
                jsonb_build_object('profile_id', NEW.id, 'role', NEW.role),
                'account:' || NEW.id::text || ':created'
            );
        end loop;

        return NEW;
    end if;

    if TG_OP = 'UPDATE' then
        if NEW.role is not distinct from OLD.role then
            return NEW;
        end if;

        v_message := format(
            '%s (%s) role changed from %s to %s.',
            coalesce(nullif(NEW.full_name, ''), 'Campus user'),
            coalesce(nullif(NEW.erp_id, ''), 'no ERP'),
            OLD.role,
            NEW.role
        );

        -- Admin provisioning creates a student first, then promotes to faculty.
        -- Update the original account notification instead of adding a duplicate.
        if OLD.role = 'student' and NEW.role = 'faculty'
           and OLD.created_at > now() - interval '5 minutes' then
            for v_admin in select id from public.profiles where role = 'admin' loop
                update public.notifications
                   set title = 'New faculty account',
                       message = format(
                           '%s (%s) joined as faculty.',
                           coalesce(nullif(NEW.full_name, ''), 'New campus user'),
                           coalesce(nullif(NEW.erp_id, ''), 'no ERP')
                       ),
                       metadata = jsonb_build_object('profile_id', NEW.id, 'role', NEW.role),
                       is_read = false,
                       read_at = null,
                       created_at = now()
                 where user_id = v_admin.id
                   and dedupe_key = 'account:' || NEW.id::text || ':created';

                if not found then
                    perform public.cb_insert_notification(
                        v_admin.id,
                        'account',
                        'New faculty account',
                        format('%s (%s) joined as faculty.', NEW.full_name, coalesce(NEW.erp_id, 'no ERP')),
                        'user-directory',
                        'profile',
                        NEW.id::text,
                        jsonb_build_object('profile_id', NEW.id, 'role', NEW.role),
                        'account:' || NEW.id::text || ':role:' || NEW.role
                    );
                end if;
            end loop;
        else
            for v_admin in select id from public.profiles where role = 'admin' loop
                perform public.cb_insert_notification(
                    v_admin.id,
                    'account',
                    'Account role updated',
                    v_message,
                    'user-directory',
                    'profile',
                    NEW.id::text,
                    jsonb_build_object('profile_id', NEW.id, 'old_role', OLD.role, 'new_role', NEW.role),
                    'account:' || NEW.id::text || ':role:' || NEW.role
                );
            end loop;
        end if;

        return NEW;
    end if;

    if TG_OP = 'DELETE' then
        v_message := format(
            '%s (%s) account was removed.',
            coalesce(nullif(OLD.full_name, ''), 'Campus user'),
            coalesce(nullif(OLD.erp_id, ''), 'no ERP')
        );

        for v_admin in select id from public.profiles where role = 'admin' loop
            perform public.cb_insert_notification(
                v_admin.id,
                'account',
                'Account removed',
                v_message,
                'user-directory',
                'profile',
                OLD.id::text,
                jsonb_build_object('profile_id', OLD.id, 'role', OLD.role),
                'account_deleted:' || OLD.id::text
            );
        end loop;

        return OLD;
    end if;

    return coalesce(NEW, OLD);
exception when others then
    raise warning 'cb_notify_profile_activity failed: %', sqlerrm;
    if TG_OP = 'DELETE' then
        return OLD;
    end if;
    return NEW;
end;
$$;

drop trigger if exists cb_profiles_notify on public.profiles;
create trigger cb_profiles_notify
    after insert or update or delete on public.profiles
    for each row execute function public.cb_notify_profile_activity();

-- ------------------------------------------------------------
-- 10. Announcement published -> audience
-- ------------------------------------------------------------
create or replace function public.cb_notify_announcement_published()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_type text;
begin
    if not NEW.is_published then
        return NEW;
    end if;

    if TG_OP = 'UPDATE' and OLD.is_published is true then
        return NEW;
    end if;

    v_type := case NEW.category
        when 'exam' then 'exam'
        when 'deadline' then 'deadline'
        when 'platform' then 'platform'
        else 'announcement'
    end;

    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    select
        p.id,
        v_type,
        NEW.title,
        left(coalesce(NEW.body, ''), 240),
        'notifications',
        'announcement',
        NEW.id::text,
        jsonb_build_object(
            'announcement_id', NEW.id,
            'category', NEW.category,
            'event_at', NEW.event_at
        ),
        'announcement:' || NEW.id::text
    from public.profiles p
    where (NEW.published_by is null or p.id <> NEW.published_by)
      and (
          NEW.audience = 'all'
          or (NEW.audience = 'student' and p.role = 'student')
          or (NEW.audience = 'faculty' and p.role = 'faculty')
      )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    return NEW;
exception when others then
    raise warning 'cb_notify_announcement_published failed: %', sqlerrm;
    return NEW;
end;
$$;

drop trigger if exists cb_announcements_notify on public.announcements;
create trigger cb_announcements_notify
    after insert or update on public.announcements
    for each row execute function public.cb_notify_announcement_published();

-- ------------------------------------------------------------
-- 11. Deadline reminder generator (run hourly by pg_cron)
-- ------------------------------------------------------------
create or replace function public.enqueue_deadline_notifications()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_count integer := 0;
    v_batch integer := 0;
begin
    -- Assignments due within 48 hours -> enrolled students.
    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    select
        se.student_id,
        'deadline',
        'Assignment due soon',
        format(
            '"%s" is due %s.',
            a.title,
            to_char(a.due_date at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH24:MI')
        ),
        'assignments',
        'assignment',
        a.id::text,
        jsonb_build_object('assignment_id', a.id, 'due_date', a.due_date),
        'assignment_due:' || a.id::text || ':48h'
    from public.assignments a
    join public.student_enrollments se on se.class_id = a.class_id
    where a.status = 'published'
      and a.due_date is not null
      and a.due_date > now()
      and a.due_date <= now() + interval '48 hours'
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    get diagnostics v_batch = row_count;
    v_count := v_count + v_batch;

    -- Exam / deadline events within 24 hours -> matching audience.
    insert into public.notifications (
        user_id, type, title, message, link_view, entity_type, entity_id, metadata, dedupe_key
    )
    select
        p.id,
        case when a.category = 'exam' then 'exam' else 'deadline' end,
        case when a.category = 'exam' then 'Exam reminder' else 'Deadline reminder' end,
        format(
            '%s: %s (due %s).',
            a.title,
            left(coalesce(a.body, ''), 160),
            to_char(a.event_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH24:MI')
        ),
        'notifications',
        'announcement',
        a.id::text,
        jsonb_build_object(
            'announcement_id', a.id,
            'category', a.category,
            'event_at', a.event_at
        ),
        'event_reminder:' || a.id::text || ':24h'
    from public.announcements a
    join public.profiles p
      on (
          a.audience = 'all'
          or (a.audience = 'student' and p.role = 'student')
          or (a.audience = 'faculty' and p.role = 'faculty')
      )
    where a.is_published = true
      and a.category in ('exam', 'deadline')
      and a.event_at is not null
      and a.event_at > now()
      and a.event_at <= now() + interval '24 hours'
      and (a.published_by is null or p.id <> a.published_by)
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    get diagnostics v_batch = row_count;
    v_count := v_count + v_batch;
    return v_count;
exception when others then
    raise warning 'enqueue_deadline_notifications failed: %', sqlerrm;
    return 0;
end;
$$;

-- Schedule hourly. Safe to re-run.
do $$
begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        begin
            perform cron.unschedule('cb-deadline-reminders');
        exception when others then
            null;
        end;

        perform cron.schedule(
            'cb-deadline-reminders',
            '15 * * * *',
            'select public.enqueue_deadline_notifications();'
        );
    else
        raise notice 'pg_cron is not enabled. Deadline reminders must be scheduled manually.';
    end if;
exception when others then
    raise notice 'Could not schedule deadline reminders: %', sqlerrm;
end $$;

-- ------------------------------------------------------------
-- 12. Supabase Realtime publication
-- ------------------------------------------------------------
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        if not exists (
            select 1
            from pg_publication_tables
            where pubname = 'supabase_realtime'
              and schemaname = 'public'
              and tablename = 'notifications'
        ) then
            begin
                alter publication supabase_realtime add table public.notifications;
            exception when others then
                raise notice 'Could not add notifications to supabase_realtime (%); add it from the Realtime dashboard.', sqlerrm;
            end;
        end if;
    else
        raise notice 'supabase_realtime publication not found; enable Realtime in the Supabase dashboard.';
    end if;
end $$;

-- ------------------------------------------------------------
-- 13. Lock down helper functions (trigger/cron only)
-- ------------------------------------------------------------
-- Supabase legacy default privileges grant EXECUTE directly to anon and
-- authenticated for new functions in public. Revoke PUBLIC plus those
-- explicit role grants. Trigger functions run as the definer owner and the
-- cron job runs as postgres, so internal execution is unaffected.
revoke all on function public.cb_insert_notification(uuid, text, text, text, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.cb_notify_assignment_published() from public, anon, authenticated;
revoke all on function public.cb_notify_note_uploaded() from public, anon, authenticated;
revoke all on function public.cb_notify_marks_changed() from public, anon, authenticated;
revoke all on function public.cb_notify_attendance_changed() from public, anon, authenticated;
revoke all on function public.cb_notify_low_attendance(uuid, uuid) from public, anon, authenticated;
revoke all on function public.cb_notify_feedback_created() from public, anon, authenticated;
revoke all on function public.cb_notify_profile_activity() from public, anon, authenticated;
revoke all on function public.cb_notify_announcement_published() from public, anon, authenticated;
revoke all on function public.enqueue_deadline_notifications() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 14. Quick verification
-- ------------------------------------------------------------
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('notifications', 'announcements')
order by tablename;

select policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('notifications', 'announcements')
order by tablename, policyname;
