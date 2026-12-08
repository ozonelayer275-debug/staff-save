-- ============================================================
-- Patch 5: remove result locking and unlock workflows.
--
-- Run once after schema_results_entries.sql and patch 3. Existing locked
-- entries/report cards become approved, and the database lock triggers and
-- unlock RPCs are removed so admins can edit approved results when needed.
-- ============================================================

drop trigger if exists results_entries_prevent_locked_edit on public.results_entries;
drop trigger if exists results_report_cards_prevent_locked_edit on public.results_report_cards;

update public.results_entries set status = 'approved' where status = 'locked';
update public.results_report_cards set status = 'approved' where status = 'locked';

alter table public.results_entries drop constraint if exists results_entries_status_check;
alter table public.results_entries
  add constraint results_entries_status_check check (status in ('draft', 'submitted', 'approved'));

alter table public.results_report_cards drop constraint if exists results_report_cards_status_check;
alter table public.results_report_cards
  add constraint results_report_cards_status_check check (status in ('draft', 'submitted', 'approved'));

drop function if exists public.results_unlock_result_entry(uuid, text);
drop function if exists public.results_unlock_report_card(uuid, text);
drop function if exists public.trg_results_prevent_locked_edit();
