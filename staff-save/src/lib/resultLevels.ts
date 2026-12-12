import type { GradingLevel, ResultLevel, SubjectRow } from './types'

export const CLASS_LEVELS: { value: ResultLevel; label: string }[] = [
  { value: 'kg', label: 'KG' },
  { value: 'nursery', label: 'Nursery' },
  { value: 'primary', label: 'Primary' },
  { value: 'jss', label: 'JSS' },
  { value: 'ss', label: 'SS' },
]

// KG through JSS use the existing six-band scale; only SS uses WAEC grading.
export function gradingLevelFor(level: ResultLevel): GradingLevel {
  return level === 'ss' ? 'ss' : 'jss'
}

export function subjectLevels(subject: SubjectRow): ResultLevel[] {
  return subject.levels?.length ? subject.levels : [subject.level]
}
