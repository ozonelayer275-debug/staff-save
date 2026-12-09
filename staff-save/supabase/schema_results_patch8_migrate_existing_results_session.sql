-- ============================================================
-- Patch 8: update the session rollover to move existing results too.
--
-- Run this if Patch 7 was already applied before its behaviour was changed.
-- It replaces the same admin-only rollover function used by the Classes page.
-- It moves classes, staff assignments, results_entries, and report cards from
-- one session to another as a single transaction. It refuses to run if the
-- destination already contains overlapping student/subject/term records.
-- ============================================================

create or replace function public.results_rollover_academic_session(
  p_from_session text,
  p_to_session text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_class_ids uuid[];
  v_count integer;
begin
  if not is_school_user() then raise exception 'Admin only'; end if;

  if btrim(p_from_session) !~ '^[0-9]{4}/[0-9]{4}$'
     or btrim(p_to_session) !~ '^[0-9]{4}/[0-9]{4}$' then
    raise exception 'Academic sessions must use the format YYYY/YYYY';
  end if;
  if btrim(p_from_session) = btrim(p_to_session) then
    raise exception 'The new academic session must be different';
  end if;

  if exists (
    select 1 from public.results_classes source
    join public.results_classes target
      on target.name = source.name and target.academic_session = btrim(p_to_session)
     and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
  ) then
    raise exception 'One or more classes already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  if exists (
    select 1 from public.results_entries source
    join public.results_entries target
      on target.student_id = source.student_id and target.subject_id = source.subject_id
     and target.term = source.term and target.academic_session = btrim(p_to_session)
     and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
  ) then
    raise exception 'Some score entries already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  if exists (
    select 1 from public.results_report_cards source
    join public.results_report_cards target
      on target.student_id = source.student_id and target.term = source.term
     and target.academic_session = btrim(p_to_session) and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
  ) then
    raise exception 'Some report cards already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  select array_agg(id), count(*) into v_class_ids, v_count
  from public.results_classes where academic_session = btrim(p_from_session);

  update public.results_entries
  set academic_session = btrim(p_to_session)
  where academic_session = btrim(p_from_session);

  update public.results_report_cards
  set academic_session = btrim(p_to_session)
  where academic_session = btrim(p_from_session);

  if v_count > 0 then
    update public.results_classes
    set academic_session = btrim(p_to_session)
    where id = any(v_class_ids);

    update public.results_class_assignments
    set academic_session = btrim(p_to_session)
    where class_id = any(v_class_ids) and academic_session = btrim(p_from_session);
  end if;

  return v_count;
end;
$$;

revoke execute on function public.results_rollover_academic_session(text, text) from public;
grant execute on function public.results_rollover_academic_session(text, text) to authenticated;
