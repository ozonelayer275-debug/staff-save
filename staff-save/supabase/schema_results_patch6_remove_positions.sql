-- ============================================================
-- Patch 6: remove all student and subject ranking positions.
--
-- Run once after schema_results_entries.sql. It removes the stored ranking
-- columns and replaces the calculation functions with versions that retain
-- averages, highs/lows, and class sizes but never calculate positions.
-- ============================================================

alter table public.results_entries drop column if exists subject_position;
alter table public.results_report_cards drop column if exists position_in_class;
alter table public.results_report_cards drop column if exists position_in_section;

create or replace function public.results_recompute_subject_cohort(
  p_class_id uuid, p_subject_id uuid, p_academic_session text, p_term text)
returns void language sql security definer set search_path = public as $$
  with cohort as (
    select id,
           avg(total) over () as avg_total,
           max(total) over () as max_total,
           min(total) over () as min_total
    from public.results_entries
    where class_id = p_class_id and subject_id = p_subject_id
      and academic_session = p_academic_session and term = p_term
      and status <> 'draft'
  )
  update public.results_entries re
  set class_average = round(cohort.avg_total, 2),
      highest_in_class = cohort.max_total,
      lowest_in_class = cohort.min_total
  from cohort where re.id = cohort.id;
$$;

create or replace function public.results_recompute_report_card_for(
  p_student_id uuid, p_academic_session text, p_term text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_class_id uuid;
  v_section text;
  v_total numeric;
  v_avg numeric;
  v_count int;
begin
  select re.class_id into v_class_id
  from public.results_entries re
  where re.student_id = p_student_id and re.academic_session = p_academic_session and re.term = p_term
  limit 1;

  if v_class_id is null then return; end if;

  select sum(total), avg(total), count(*) into v_total, v_avg, v_count
  from public.results_entries
  where student_id = p_student_id and class_id = v_class_id
    and academic_session = p_academic_session and term = p_term and status <> 'draft';

  select section into v_section from public.results_classes where id = v_class_id;

  insert into public.results_report_cards (student_id, class_id, academic_session, term, entered_by)
  values (
    p_student_id, v_class_id, p_academic_session, p_term,
    (select entered_by from public.results_entries
      where student_id = p_student_id and class_id = v_class_id
        and academic_session = p_academic_session and term = p_term limit 1)
  ) on conflict (student_id, academic_session, term) do nothing;

  update public.results_report_cards
  set overall_total = v_total, overall_average = round(v_avg, 2)
  where student_id = p_student_id and academic_session = p_academic_session and term = p_term;

  update public.results_report_cards
  set class_size = (
    select count(*) from public.results_report_cards
    where class_id = v_class_id and academic_session = p_academic_session and term = p_term
      and status <> 'draft'
  )
  where class_id = v_class_id and academic_session = p_academic_session and term = p_term;

  if v_section is not null then
    with section_stats as (
      select count(*) as n, avg(rc.overall_average) as sec_avg,
             max(rc.overall_average) as sec_max, min(rc.overall_average) as sec_min
      from public.results_report_cards rc
      join public.results_classes c on c.id = rc.class_id
      where c.section = v_section and c.academic_session = p_academic_session
        and rc.term = p_term and rc.status <> 'draft'
    ), section_rows as (
      select rc.id from public.results_report_cards rc
      join public.results_classes c on c.id = rc.class_id
      where c.section = v_section and c.academic_session = p_academic_session
        and rc.term = p_term and rc.status <> 'draft'
    )
    update public.results_report_cards rc
    set section_size = section_stats.n,
        section_average = round(section_stats.sec_avg, 2),
        highest_average_in_section = section_stats.sec_max,
        lowest_average_in_section = section_stats.sec_min
    from section_stats, section_rows where rc.id = section_rows.id;
  end if;
end;
$$;
