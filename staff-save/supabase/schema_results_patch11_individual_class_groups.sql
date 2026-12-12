-- ============================================================
-- Patch 11: individual KG, Nursery, Primary, JSS and SS class groups.
--
-- One subject can belong to more than one group through results_subjects.levels.
-- KG, Nursery, Primary and JSS use the existing JSS six-band grade scale;
-- SS continues to use the WAEC nine-band scale.
-- ============================================================

alter table public.results_classes drop constraint if exists results_classes_level_check;
alter table public.results_classes
  add constraint results_classes_level_check check (level in ('kg', 'nursery', 'primary', 'jss', 'ss'));

alter table public.results_subjects
  add column if not exists levels text[];

update public.results_subjects
set levels = case
  when level = 'ss' then array['ss']::text[]
  else array['kg', 'nursery', 'primary', 'jss']::text[]
end
where levels is null or cardinality(levels) = 0;

alter table public.results_subjects alter column levels set not null;
alter table public.results_subjects alter column levels set default array['jss']::text[];
alter table public.results_subjects drop constraint if exists results_subjects_levels_check;
alter table public.results_subjects
  add constraint results_subjects_levels_check
  check (levels <@ array['kg', 'nursery', 'primary', 'jss', 'ss']::text[] and cardinality(levels) > 0);

-- Map existing class names to the new individual groups. Other custom class
-- names stay in their current group until an admin edits them.
update public.results_classes
set level = case
  when lower(name) ~ '^kg' then 'kg'
  when lower(name) ~ '^nursery' then 'nursery'
  when lower(name) ~ '^primary' then 'primary'
  when lower(name) ~ '^jss' then 'jss'
  when lower(name) ~ '^ss' then 'ss'
  else level
end;

create or replace function public.trg_results_entries_before_write()
returns trigger language plpgsql as $$
declare
  v_level text;
  v_weight numeric;
begin
  new.total := coalesce(new.test1, 0) + coalesce(new.test2, 0) + coalesce(new.exam, 0);
  new.updated_at := now();

  select level into v_level from public.results_classes where id = new.class_id;

  select grade, meaning into new.grade, new.remark
  from public.results_grading_scales
  where level = case when v_level = 'ss' then 'ss' else 'jss' end
    and new.total >= min_score and new.total <= max_score
  order by display_order limit 1;

  if v_level = 'ss' then
    select weight into v_weight from public.results_subjects where id = new.subject_id;
    new.weighted_score := round(new.total * coalesce(v_weight, 1), 2);
  else
    new.weighted_score := null;
  end if;
  return new;
end;
$$;
