-- ============================================================
-- Patch 12: correct report-card roster counts and allow missing-subject
-- approval overrides.
--
-- Class size now comes from the roster, not from how many report cards happen
-- to be non-draft. A manually approved card with an "ignore missing subjects"
-- audit entry remains approved when later score changes occur.
-- ============================================================

create or replace function public.results_refresh_report_card_roster_counts(
  p_class_id uuid, p_academic_session text, p_term text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_section text;
begin
  select section into v_section from public.results_classes where id = p_class_id;

  update public.results_report_cards rc
  set class_size = (
    select count(*) from public.results_students rs where rs.class_id = p_class_id
  )
  where rc.class_id = p_class_id and rc.academic_session = p_academic_session and rc.term = p_term;

  if v_section is not null then
    update public.results_report_cards rc
    set section_size = (
      select count(*) from public.results_students rs
      join public.results_classes c on c.id = rs.class_id
      where c.section = v_section
    )
    where rc.class_id = p_class_id and rc.academic_session = p_academic_session and rc.term = p_term;
  end if;
end;
$$;

create or replace function public.results_sync_report_card_status(
  p_student_id uuid, p_academic_session text, p_term text
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_class_id uuid;
  v_subject_count integer;
  v_approved_count integer;
  v_changed integer;
  v_manual_override boolean;
begin
  select class_id,
    coalesce(edit_history @> '[{"action":"approve_with_missing_subjects"}]'::jsonb, false)
  into v_class_id, v_manual_override
  from public.results_report_cards
  where student_id = p_student_id and academic_session = p_academic_session and term = p_term;
  if v_class_id is null then return false; end if;

  -- An administrator has explicitly accepted the missing subjects; do not
  -- automatically reverse that decision on later score edits.
  if v_manual_override then return false; end if;

  select count(*) into v_subject_count from public.results_class_subjects where class_id = v_class_id;
  if v_subject_count = 0 then return false; end if;

  select count(*) into v_approved_count
  from public.results_class_subjects cs
  join public.results_entries re on re.subject_id = cs.subject_id
    and re.student_id = p_student_id and re.class_id = v_class_id
    and re.academic_session = p_academic_session and re.term = p_term
    and re.status = 'approved'
  where cs.class_id = v_class_id;

  if v_approved_count = v_subject_count then
    update public.results_report_cards
    set status = 'approved', approved_by = coalesce(approved_by, auth.uid()), approved_at = coalesce(approved_at, now())
    where student_id = p_student_id and academic_session = p_academic_session and term = p_term
      and status <> 'approved';
  end if;
  get diagnostics v_changed = row_count;
  return v_changed > 0;
end;
$$;

create or replace function public.trg_results_entries_after_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_level text;
begin
  select level into v_level from public.results_classes where id = new.class_id;
  if v_level <> 'ss' then
    perform public.results_recompute_cumulative_averages(new.student_id, new.subject_id, new.academic_session);
  end if;
  if new.status <> 'draft' then
    perform public.results_recompute_subject_cohort(new.class_id, new.subject_id, new.academic_session, new.term);
  end if;
  perform public.results_recompute_report_card_for(new.student_id, new.academic_session, new.term);
  perform public.results_sync_report_card_status(new.student_id, new.academic_session, new.term);
  perform public.results_recompute_report_card_for(new.student_id, new.academic_session, new.term);
  perform public.results_refresh_report_card_roster_counts(new.class_id, new.academic_session, new.term);
  return new;
end;
$$;

-- Correct counts and synchronize all existing report cards immediately.
do $$
declare r record;
begin
  for r in select distinct student_id, class_id, academic_session, term from public.results_report_cards loop
    perform public.results_sync_report_card_status(r.student_id, r.academic_session, r.term);
    perform public.results_recompute_report_card_for(r.student_id, r.academic_session, r.term);
    perform public.results_refresh_report_card_roster_counts(r.class_id, r.academic_session, r.term);
  end loop;
end;
$$;
