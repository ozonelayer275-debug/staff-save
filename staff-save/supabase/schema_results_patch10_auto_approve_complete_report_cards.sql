-- ============================================================
-- Patch 10: auto-approve a report card when all subject scores are approved.
--
-- Run after the results entries schema and patch 3. A report card returns to
-- draft if any of its approved subject scores is later sent back to draft.
-- ============================================================

create or replace function public.results_sync_report_card_status(
  p_student_id uuid, p_academic_session text, p_term text
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_class_id uuid;
  v_subject_count integer;
  v_approved_count integer;
  v_changed integer;
begin
  select class_id into v_class_id from public.results_report_cards
  where student_id = p_student_id and academic_session = p_academic_session and term = p_term;
  if v_class_id is null then return false; end if;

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
  else
    update public.results_report_cards
    set status = 'draft', approved_by = null, approved_at = null
    where student_id = p_student_id and academic_session = p_academic_session and term = p_term
      and status = 'approved';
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
  if public.results_sync_report_card_status(new.student_id, new.academic_session, new.term) then
    perform public.results_recompute_report_card_for(new.student_id, new.academic_session, new.term);
  end if;
  return new;
end;
$$;

-- Bring existing report cards into sync immediately; future score approvals
-- are handled by the trigger function above.
do $$
declare
  r record;
begin
  for r in
    select distinct student_id, academic_session, term
    from public.results_entries
  loop
    perform public.results_recompute_report_card_for(r.student_id, r.academic_session, r.term);
    if public.results_sync_report_card_status(r.student_id, r.academic_session, r.term) then
      perform public.results_recompute_report_card_for(r.student_id, r.academic_session, r.term);
    end if;
  end loop;
end;
$$;
