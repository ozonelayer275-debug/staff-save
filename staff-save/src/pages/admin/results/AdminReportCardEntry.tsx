import { useEffect, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import ReportCardEntryForm from '@/components/results/ReportCardEntryForm'
import AdminStudentSubjectScores from '@/components/results/AdminStudentSubjectScores'
import type { ClassRow, Term } from '@/lib/types'

export default function AdminReportCardEntry() {
  const { classId, studentId } = useParams<{ classId: string; studentId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [cls, setCls] = useState<ClassRow | null>(null)
  const [availableSessions, setAvailableSessions] = useState<string[]>([])
  const [reportCardRefresh, setReportCardRefresh] = useState(0)
  const term = (searchParams.get('term') ?? '1') as Term

  useEffect(() => {
    if (!classId) return
    supabase.from('results_classes').select('*').eq('id', classId).single().then(({ data }) => setCls(data ?? null))
  }, [classId])

  useEffect(() => {
    if (!studentId) return
    Promise.all([
      supabase.from('results_entries').select('academic_session').eq('student_id', studentId),
      supabase.from('results_report_cards').select('academic_session').eq('student_id', studentId),
    ]).then(([entriesResult, cardsResult]) => {
      const sessions = new Set<string>()
      for (const row of (entriesResult.data ?? []) as any[]) sessions.add(row.academic_session)
      for (const row of (cardsResult.data ?? []) as any[]) sessions.add(row.academic_session)
      setAvailableSessions(Array.from(sessions).sort().reverse())
    })
  }, [studentId])

  if (!classId || !studentId || !cls) return null
  const academicSession = searchParams.get('session') ?? cls.academic_session
  const sessionOptions = Array.from(new Set([cls.academic_session, ...availableSessions])).sort().reverse()

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link to={`/admin/results/roster/${classId}`} className="text-xs text-stone-400 hover:text-stone-600">&larr; Back to Roster</Link>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Academic session"
            value={academicSession}
            onChange={e => setSearchParams({ session: e.target.value, term })}
            className="border border-stone-200 bg-white rounded-lg px-2.5 py-1.5 text-xs font-medium text-stone-600 focus:outline-none focus:ring-2 focus:ring-brand-400"
          >
            {sessionOptions.map(session => <option key={session} value={session}>{session}</option>)}
          </select>
          <div className="flex items-center gap-1 bg-white border border-stone-200 rounded-lg p-1">
            {(['1', '2', '3'] as Term[]).map(t => (
              <button
                key={t}
                onClick={() => setSearchParams({ session: academicSession, term: t })}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${
                  term === t ? 'bg-brand-600 text-white' : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Term {t}
              </button>
            ))}
          </div>
        </div>
      </div>
      <AdminStudentSubjectScores
        studentId={studentId}
        classId={classId}
        academicSession={academicSession}
        term={term}
        onScoresStatusChanged={() => setReportCardRefresh(value => value + 1)}
      />
      <div className="border-t border-stone-200 pt-4">
        <ReportCardEntryForm key={`${academicSession}-${term}-${reportCardRefresh}`} studentId={studentId} classId={classId} academicSession={academicSession} term={term} role="admin" />
      </div>
    </div>
  )
}
