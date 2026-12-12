import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import type { ClassRow, ResultLevel } from '@/lib/types'
import { CLASS_LEVELS } from '@/lib/resultLevels'

const EMPTY_FORM = { name: '', level: 'jss' as ResultLevel, section: '', academic_session: currentSession() }

function currentSession() {
  const now = new Date()
  const y = now.getFullYear()
  // Nigerian school sessions typically run Sep–Jul; before September, treat as the tail of last year's session.
  return now.getMonth() >= 8 ? `${y}/${y + 1}` : `${y - 1}/${y}`
}

type Modal = { type: 'add' } | { type: 'edit'; row: ClassRow } | null
type SessionChangeScope = 'future' | 'all' | 'selected' | 'date-range'

interface RolloverCard {
  id: string
  studentName: string
  regNo: string
  term: string
  createdAt: string
}

export default function AdminClasses() {
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<Modal>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionFilter, setSessionFilter] = useState<string>('all')
  const [rolloverOpen, setRolloverOpen] = useState(false)
  const [rolloverFrom, setRolloverFrom] = useState('')
  const [rolloverTo, setRolloverTo] = useState(currentSession())
  const [rollingOver, setRollingOver] = useState(false)
  const [rolloverError, setRolloverError] = useState<string | null>(null)
  const [rolloverScope, setRolloverScope] = useState<SessionChangeScope>('future')
  const [rolloverCards, setRolloverCards] = useState<RolloverCard[]>([])
  const [cardsLoading, setCardsLoading] = useState(false)
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  useEffect(() => { fetchClasses() }, [])

  async function fetchClasses() {
    setLoading(true)
    const { data } = await supabase.from('results_classes').select('*').order('academic_session', { ascending: false }).order('name')
    setClasses(data ?? [])
    setLoading(false)
  }

  function openAdd() {
    setForm({ ...EMPTY_FORM, academic_session: sessionFilter !== 'all' ? sessionFilter : currentSession() })
    setError(null)
    setModal({ type: 'add' })
  }

  function openEdit(row: ClassRow) {
    setForm({ name: row.name, level: row.level, section: row.section ?? '', academic_session: row.academic_session })
    setError(null)
    setModal({ type: 'edit', row })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)

    const payload = {
      name: form.name.trim(),
      level: form.level,
      section: form.section.trim() || null,
      academic_session: form.academic_session.trim(),
    }

    const { error: err } = modal?.type === 'edit'
      ? await supabase.from('results_classes').update(payload).eq('id', modal.row.id)
      : await supabase.from('results_classes').insert(payload)

    if (err) { setError(err.message); setSaving(false); return }
    await fetchClasses()
    setModal(null)
    setSaving(false)
  }

  async function handleDelete(row: ClassRow) {
    if (!confirm(`Delete ${row.name} (${row.academic_session})? This is only possible if no students or assignments reference it.`)) return
    const { error: err } = await supabase.from('results_classes').delete().eq('id', row.id)
    if (err) { alert(err.message); return }
    fetchClasses()
  }

  async function loadRolloverCards(session: string) {
    if (!session) { setRolloverCards([]); return }
    setCardsLoading(true)
    const { data } = await supabase.from('results_report_cards')
      .select('id, student_id, term, created_at, students:results_students(first_name, last_name, reg_no_or_bece_no)')
      .eq('academic_session', session)
      .order('created_at', { ascending: false })
    setRolloverCards((data ?? []).map((row: any) => {
      const student = Array.isArray(row.students) ? row.students[0] : row.students
      return {
        id: row.id,
        studentName: `${student?.first_name ?? 'Unknown'} ${student?.last_name ?? 'student'}`,
        regNo: student?.reg_no_or_bece_no ?? '—',
        term: row.term,
        createdAt: row.created_at,
      }
    }))
    setCardsLoading(false)
  }

  async function openRollover() {
    const sourceSession = sessionFilter !== 'all' ? sessionFilter : sessions[0] ?? ''
    setRolloverFrom(sourceSession)
    setRolloverTo(currentSession())
    setRolloverError(null)
    setRolloverScope('future')
    setSelectedCardIds([])
    setDateFrom('')
    setDateTo('')
    setRolloverOpen(true)
    await loadRolloverCards(sourceSession)
  }

  function changeRolloverSource(session: string) {
    setRolloverFrom(session)
    setSelectedCardIds([])
    setRolloverError(null)
    void loadRolloverCards(session)
  }

  function toggleCard(id: string) {
    setSelectedCardIds(ids => ids.includes(id) ? ids.filter(cardId => cardId !== id) : [...ids, id])
  }

  async function handleRollover(e: React.FormEvent) {
    e.preventDefault()
    const from = rolloverFrom.trim()
    const to = rolloverTo.trim()
    if (!from || !to) { setRolloverError('Choose the current and new academic sessions.'); return }
    if (from === to) { setRolloverError('The new session must be different from the current session.'); return }
    if (rolloverScope === 'selected' && selectedCardIds.length === 0) { setRolloverError('Select at least one report card.'); return }
    if (rolloverScope === 'date-range' && (!dateFrom || !dateTo)) { setRolloverError('Choose both dates for the report-card creation range.'); return }
    if (rolloverScope === 'date-range' && dateFrom > dateTo) { setRolloverError('The start date must be before the end date.'); return }

    const datedCards = rolloverCards.filter(card => card.createdAt.slice(0, 10) >= dateFrom && card.createdAt.slice(0, 10) <= dateTo)
    if (rolloverScope === 'date-range' && datedCards.length === 0) { setRolloverError('No report cards were created in that date range.'); return }
    const scopeDescription = rolloverScope === 'future' ? 'future records only'
      : rolloverScope === 'all' ? 'all existing results and report cards'
      : rolloverScope === 'selected' ? `${selectedCardIds.length} selected report card(s) and their matching scores`
      : `${datedCards.length} report card(s) created in the selected date range and their matching scores`
    if (!confirm(`Change ${classes.filter(c => c.academic_session === from).length} class(es) from ${from} to ${to}, and move ${scopeDescription}? This cannot be undone automatically.`)) return

    setRollingOver(true)
    setRolloverError(null)
    const { error: err } = await supabase.rpc('results_change_academic_session', {
      p_from_session: from,
      p_to_session: to,
      p_scope: rolloverScope,
      p_report_card_ids: rolloverScope === 'selected' ? selectedCardIds : null,
      p_start_date: rolloverScope === 'date-range' ? dateFrom : null,
      p_end_date: rolloverScope === 'date-range' ? dateTo : null,
    })
    if (err) { setRolloverError(err.message); setRollingOver(false); return }
    setSessionFilter(to)
    await fetchClasses()
    setRolloverOpen(false)
    setRollingOver(false)
  }

  if (loading) return <div className="text-sm text-stone-400 py-8 text-center">Loading classes…</div>

  const sessions = Array.from(new Set(classes.map(c => c.academic_session)))
  const visible = sessionFilter === 'all' ? classes : classes.filter(c => c.academic_session === sessionFilter)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-stone-500">Session</label>
          <select
            value={sessionFilter}
            onChange={e => setSessionFilter(e.target.value)}
            className="border border-stone-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
          >
            <option value="all">All sessions</option>
            {sessions.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={openRollover} disabled={sessions.length === 0} className="border border-brand-300 text-brand-700 text-sm px-4 py-2 rounded-lg hover:bg-brand-50 disabled:opacity-40 transition-colors">
            Change Session
          </button>
          <button onClick={openAdd} className="bg-brand-600 text-white text-sm px-4 py-2 rounded-lg hover:bg-brand-700 transition-colors">
            + Add Class
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {visible.map(c => (
          <div key={c.id} className="bg-white rounded-xl border border-stone-200/80 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-stone-800 text-sm">{c.name}{c.section ? ` ${c.section}` : ''}</p>
                <p className="text-xs text-stone-400 mt-0.5">{c.academic_session}</p>
              </div>
              <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wide ${
                c.level === 'ss' ? 'bg-violet-50 text-violet-700 border border-violet-200' : 'bg-sky-50 text-sky-700 border border-sky-200'
              }`}>
                {c.level}
              </span>
            </div>
            <div className="flex gap-3 mt-3 flex-wrap">
              <Link to={`/admin/results/roster/${c.id}`} className="text-xs text-brand-600 hover:text-brand-800 font-medium">Roster</Link>
              <Link to={`/admin/results/entry/${c.id}`} className="text-xs text-brand-600 hover:text-brand-800 font-medium">Gradebook</Link>
              <Link to={`/admin/results/export/${c.id}`} className="text-xs text-brand-600 hover:text-brand-800 font-medium">Export</Link>
              <button onClick={() => openEdit(c)} className="text-xs text-brand-600 hover:text-brand-800 font-medium">Edit</button>
              <button onClick={() => handleDelete(c)} className="text-xs text-red-400 hover:text-red-600 font-medium">Delete</button>
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <div className="col-span-full text-center py-12 text-stone-400 text-sm">No classes yet. Click "+ Add Class" to get started.</div>
        )}
      </div>

      {modal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white/90 backdrop-blur-xl border border-white/60 rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <h3 className="font-semibold text-stone-800 mb-4">{modal.type === 'edit' ? `Edit — ${modal.row.name}` : 'Add Class'}</h3>
            <form onSubmit={handleSubmit} className="space-y-3">
              <Field label="Class Name" value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} required placeholder="e.g. JSS1, SSS2" />
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Level</label>
                <select
                  value={form.level}
                  onChange={e => setForm(f => ({ ...f, level: e.target.value as ResultLevel }))}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                >
                  {CLASS_LEVELS.map(level => (
                    <option key={level.value} value={level.value}>
                      {level.label}{level.value === 'ss' ? ' (WAEC 9-band grading)' : ' (6-band grading)'}
                    </option>
                  ))}
                </select>
              </div>
              <Field label="Section (optional)" value={form.section} onChange={v => setForm(f => ({ ...f, section: v }))} placeholder="e.g. A" />
              <Field label="Academic Session" value={form.academic_session} onChange={v => setForm(f => ({ ...f, academic_session: v }))} required placeholder="e.g. 2025/2026" />
              {error && <p className="text-red-500 text-xs">{error}</p>}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setModal(null)} className="flex-1 border border-stone-200 text-stone-600 text-sm py-2.5 rounded-lg hover:bg-stone-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white text-sm py-2.5 rounded-lg hover:bg-brand-700 disabled:opacity-60">
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {rolloverOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white/90 backdrop-blur-xl border border-white/60 rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <h3 className="font-semibold text-stone-800">Change Academic Session</h3>
            <p className="text-sm text-stone-500 mt-1 mb-4">Choose exactly which existing report cards should move. Classes and staff assignments always move into the new session so future work uses it.</p>
            <form onSubmit={handleRollover} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Current Session</label>
                <select value={rolloverFrom} onChange={e => changeRolloverSource(e.target.value)} required className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                  {sessions.map(session => <option key={session} value={session}>{session} ({classes.filter(c => c.academic_session === session).length} classes)</option>)}
                </select>
              </div>
              <Field label="New Academic Session" value={rolloverTo} onChange={setRolloverTo} required placeholder="e.g. 2026/2027" />
              <div className="space-y-2">
                <p className="text-xs font-medium text-stone-600">Existing report cards to move</p>
                <label className="flex gap-2 text-sm text-stone-700"><input type="radio" name="rollover-scope" checked={rolloverScope === 'future'} onChange={() => setRolloverScope('future')} /> Future records only — keep all existing cards in {rolloverFrom}.</label>
                <label className="flex gap-2 text-sm text-stone-700"><input type="radio" name="rollover-scope" checked={rolloverScope === 'all'} onChange={() => setRolloverScope('all')} /> All existing cards and scores.</label>
                <label className="flex gap-2 text-sm text-stone-700"><input type="radio" name="rollover-scope" checked={rolloverScope === 'selected'} onChange={() => setRolloverScope('selected')} /> Choose specific report cards.</label>
                <label className="flex gap-2 text-sm text-stone-700"><input type="radio" name="rollover-scope" checked={rolloverScope === 'date-range'} onChange={() => setRolloverScope('date-range')} /> Cards created within a date range.</label>
              </div>

              {rolloverScope === 'date-range' && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Created from" type="date" value={dateFrom} onChange={setDateFrom} />
                  <Field label="Created to" type="date" value={dateTo} onChange={setDateTo} />
                </div>
              )}

              {rolloverScope === 'selected' && (
                <div className="rounded-lg border border-stone-200 max-h-48 overflow-y-auto divide-y divide-stone-100">
                  {cardsLoading ? <p className="p-3 text-xs text-stone-400">Loading report cards…</p> : rolloverCards.length === 0 ? <p className="p-3 text-xs text-stone-400">No report cards in this session.</p> : rolloverCards.map(card => (
                    <label key={card.id} className="flex items-center gap-2 p-2.5 text-xs text-stone-700 cursor-pointer hover:bg-stone-50">
                      <input type="checkbox" checked={selectedCardIds.includes(card.id)} onChange={() => toggleCard(card.id)} className="accent-brand-600" />
                      <span>{card.studentName} · {card.regNo} · Term {card.term} · {card.createdAt.slice(0, 10)}</span>
                    </label>
                  ))}
                </div>
              )}
              {rolloverError && <p className="text-red-500 text-xs">{rolloverError}</p>}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setRolloverOpen(false)} className="flex-1 border border-stone-200 text-stone-600 text-sm py-2.5 rounded-lg hover:bg-stone-50">Cancel</button>
                <button type="submit" disabled={rollingOver} className="flex-1 bg-brand-600 text-white text-sm py-2.5 rounded-lg hover:bg-brand-700 disabled:opacity-60">
                  {rollingOver ? 'Changing…' : 'Change Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, value, onChange, type = 'text', required = false, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void
  type?: string; required?: boolean; placeholder?: string
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-stone-600 mb-1">{label}</label>
      <input
        type={type} value={value} onChange={e => onChange(e.target.value)}
        required={required} placeholder={placeholder}
        className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
      />
    </div>
  )
}
