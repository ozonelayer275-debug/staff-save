import type { ResultStatus } from '@/lib/types'

const STYLES: Record<ResultStatus, string> = {
  draft:     'bg-stone-100 text-stone-500 border-stone-200',
  submitted: 'bg-sky-50 text-sky-700 border-sky-200',
  approved:  'bg-emerald-50 text-emerald-700 border-emerald-200',
}

const LABELS: Record<ResultStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
}

export default function StatusChip({ status }: { status: ResultStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center text-[11px] px-2 py-0.5 rounded-full font-medium border bg-white text-stone-400 border-stone-200">
        Not started
      </span>
    )
  }
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium border ${STYLES[status]}`}>
      {LABELS[status]}
    </span>
  )
}
