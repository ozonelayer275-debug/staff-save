-- ============================================================
-- Patch 9: selective academic-session changes.
--
-- The Classes page can now move only future records, every existing record,
-- specific report cards, or report cards created during a date range. When a
-- report card moves, its student's score entries for that same term move too.
-- ============================================================

create or replace function public.results_change_academic_session(
  p_from_session text,
  p_to_session text,
  p_scope text,
  p_report_card_ids uuid[] default null,
  p_start_date date default null,
  p_end_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_class_ids uuid[];
  v_class_count integer;
  v_card_ids uuid[];
  v_entry_count integer := 0;
  v_card_count integer := 0;
begin
  if not is_school_user() then raise exception 'Admin only'; end if;
  if btrim(p_from_session) !~ '^[0-9]{4}/[0-9]{4}$'
     or btrim(p_to_session) !~ '^[0-9]{4}/[0-9]{4}$' then
    raise exception 'Academic sessions must use the format YYYY/YYYY';
  end if;
  if btrim(p_from_session) = btrim(p_to_session) then
    raise exception 'The new academic session must be different';
  end if;
  if p_scope not in ('future', 'all', 'selected', 'date-range') then
    raise exception 'Invalid migration scope';
  end if;

  if exists (
    select 1 from public.results_classes source
    join public.results_classes target on target.name = source.name
      and target.academic_session = btrim(p_to_session) and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
  ) then
    raise exception 'One or more classes already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  select array_agg(id), count(*) into v_class_ids, v_class_count
  from public.results_classes where academic_session = btrim(p_from_session);

  if p_scope = 'all' then
    select array_agg(id) into v_card_ids from public.results_report_cards
    where academic_session = btrim(p_from_session);
  elsif p_scope = 'selected' then
    if coalesce(cardinality(p_report_card_ids), 0) = 0 then raise exception 'Select at least one report card'; end if;
    select array_agg(id) into v_card_ids from public.results_report_cards
    where academic_session = btrim(p_from_session) and id = any(p_report_card_ids);
    if coalesce(cardinality(v_card_ids), 0) <> cardinality(p_report_card_ids) then
      raise exception 'One or more selected report cards do not belong to session %', btrim(p_from_session);
    end if;
  elsif p_scope = 'date-range' then
    if p_start_date is null or p_end_date is null or p_start_date > p_end_date then
      raise exception 'Provide a valid report-card creation date range';
    end if;
    select array_agg(id) into v_card_ids from public.results_report_cards
    where academic_session = btrim(p_from_session)
      and created_at::date between p_start_date and p_end_date;
    if coalesce(cardinality(v_card_ids), 0) = 0 then raise exception 'No report cards were created in that date range'; end if;
  end if;

  -- Refuse to overwrite target-session data. For a selective migration, only
  -- the entries linked to the chosen report cards are considered.
  if exists (
    select 1 from public.results_entries source
    left join public.results_report_cards card
      on card.student_id = source.student_id and card.term = source.term
     and card.academic_session = source.academic_session
    join public.results_entries target
      on target.student_id = source.student_id and target.subject_id = source.subject_id
     and target.term = source.term and target.academic_session = btrim(p_to_session)
     and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
      and (p_scope = 'all' or (p_scope in ('selected', 'date-range') and card.id = any(v_card_ids)))
  ) then
    raise exception 'Matching score entries already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  if exists (
    select 1 from public.results_report_cards source
    join public.results_report_cards target
      on target.student_id = source.student_id and target.term = source.term
     and target.academic_session = btrim(p_to_session) and target.id <> source.id
    where source.academic_session = btrim(p_from_session)
      and (p_scope = 'all' or (p_scope in ('selected', 'date-range') and source.id = any(v_card_ids)))
  ) then
    raise exception 'Matching report cards already exist in session %; no records were changed', btrim(p_to_session);
  end if;

  if p_scope = 'all' then
    update public.results_entries set academic_session = btrim(p_to_session)
    where academic_session = btrim(p_from_session);
    get diagnostics v_entry_count = row_count;

    update public.results_report_cards set academic_session = btrim(p_to_session)
    where academic_session = btrim(p_from_session);
    get diagnostics v_card_count = row_count;
  elsif p_scope in ('selected', 'date-range') then
    update public.results_entries entry
    set academic_session = btrim(p_to_session)
    from public.results_report_cards card
    where card.id = any(v_card_ids)
      and entry.student_id = card.student_id and entry.term = card.term
      and entry.academic_session = btrim(p_from_session);
    get diagnostics v_entry_count = row_count;

    update public.results_report_cards set academic_session = btrim(p_to_session)
    where id = any(v_card_ids);
    get diagnostics v_card_count = row_count;
  end if;

  if v_class_count > 0 then
    update public.results_classes set academic_session = btrim(p_to_session)
    where id = any(v_class_ids);
    update public.results_class_assignments set academic_session = btrim(p_to_session)
    where class_id = any(v_class_ids) and academic_session = btrim(p_from_session);
  end if;

  return jsonb_build_object('classes_moved', v_class_count, 'entries_moved', v_entry_count, 'report_cards_moved', v_card_count);
end;
$$;

revoke execute on function public.results_change_academic_session(text, text, text, uuid[], date, date) from public;
grant execute on function public.results_change_academic_session(text, text, text, uuid[], date, date) to authenticated;
