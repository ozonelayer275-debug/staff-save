// Nursery and primary report cards use a Head Teacher's report rather than a
// Principal's report. Class names can include a section (for example,
// "Primary 5 A"), so the check intentionally matches the beginning only.
export function usesHeadTeacherReport(className: string): boolean {
  return /^(?:nursery(?:\s*[12])?|primary\s*[1-5])(?:\s|$)/i.test(className.trim())
}

// These standard comments are calculated from the overall average, rather
// than an individual subject score. A manually entered Head Teacher's report
// always takes precedence over this suggestion.
export function automaticHeadTeacherRemark(overallAverage: number | null): string | null {
  if (overallAverage == null) return null
  if (overallAverage < 30) return 'Needs significant improvement. Please work harder.'
  if (overallAverage < 50) return 'Needs improvement. More effort is required.'
  if (overallAverage <= 60) return 'A satisfactory performance. Keep it up.'
  if (overallAverage < 80) return 'A good performance. Keep striving for excellence.'
  return 'An excellent performance. Keep it up.'
}
