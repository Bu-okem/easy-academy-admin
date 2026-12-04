import { parseCsv } from './csv'

export type ImportMarkStatus = 'present' | 'absent' | 'excused' | 'incomplete'

export interface MarkRosterStudent {
  studentId: string
  fullName: string
}

export interface ParsedMarkRow {
  rowNumber: number
  studentName: string
  studentId: string | null
  status: ImportMarkStatus | null
  score?: number
  error: string | null
}

export interface MarksCsvParseResult {
  rows: ParsedMarkRow[]
  validEntries: Array<{ studentId: string; status: ImportMarkStatus; score?: number }>
  errorCount: number
}

const VALID_STATUSES = new Set<ImportMarkStatus>(['present', 'absent', 'excused', 'incomplete'])

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Parses a marks CSV (`Student Name, Status, Score` or `Student Name, Score`)
 * against the selected class roster and assessment maximum score.
 */
export function parseMarksCsv(
  rawCsv: string,
  roster: readonly MarkRosterStudent[],
  maxScore: number
): MarksCsvParseResult {
  if (!rawCsv.trim()) {
    return { rows: [], validEntries: [], errorCount: 0 }
  }

  const grid = parseCsv(rawCsv)
  if (grid.length === 0) {
    return { rows: [], validEntries: [], errorCount: 0 }
  }

  const firstRowLower = grid[0]!.map((c) => c.toLowerCase())
  const hasHeader =
    firstRowLower.some((c) => c.includes('student') || c.includes('name')) &&
    firstRowLower.some((c) => c.includes('score') || c.includes('mark') || c.includes('status'))

  const dataRows = hasHeader ? grid.slice(1) : grid

  // Map normalized student names -> matching student IDs (flags ambiguous duplicate names in a class).
  const rosterByName = new Map<string, string[]>()
  for (const student of roster) {
    const key = normalizeName(student.fullName)
    const list = rosterByName.get(key)
    if (list) list.push(student.studentId)
    else rosterByName.set(key, [student.studentId])
  }

  const seenStudentIds = new Set<string>()
  const parsedRows: ParsedMarkRow[] = []
  const validEntries: Array<{ studentId: string; status: ImportMarkStatus; score?: number }> = []

  for (let i = 0; i < dataRows.length; i++) {
    const cols = dataRows[i]!
    const rowNumber = hasHeader ? i + 2 : i + 1
    const studentName = (cols[0] ?? '').trim()

    if (!studentName) {
      parsedRows.push({
        rowNumber,
        studentName: '',
        studentId: null,
        status: null,
        error: 'Student name is required.',
      })
      continue
    }

    const matches = rosterByName.get(normalizeName(studentName)) ?? []
    if (matches.length === 0) {
      parsedRows.push({
        rowNumber,
        studentName,
        studentId: null,
        status: null,
        error: 'Student is not enrolled in this class.',
      })
      continue
    }
    if (matches.length > 1) {
      parsedRows.push({
        rowNumber,
        studentName,
        studentId: null,
        status: null,
        error: 'Multiple students in this class share this name.',
      })
      continue
    }

    const studentId = matches[0]!
    if (seenStudentIds.has(studentId)) {
      parsedRows.push({
        rowNumber,
        studentName,
        studentId,
        status: null,
        error: 'Duplicate row for this student in CSV.',
      })
      continue
    }
    seenStudentIds.add(studentId)

    // Support either [Name, Status, Score] (3+ cols) or [Name, Score] (2 cols).
    let rawStatus = ''
    let rawScore = ''
    if (cols.length === 2) {
      const candidate = (cols[1] ?? '').trim().toLowerCase()
      if (VALID_STATUSES.has(candidate as ImportMarkStatus)) {
        rawStatus = candidate
      } else {
        rawStatus = 'present'
        rawScore = (cols[1] ?? '').trim()
      }
    } else {
      rawStatus = (cols[1] ?? '').trim().toLowerCase()
      rawScore = (cols[2] ?? '').trim()
      if (!rawStatus && rawScore !== '') {
        rawStatus = 'present'
      }
    }

    // Blank status and blank score means ungraded/not yet entered -> skip row cleanly.
    if (!rawStatus && rawScore === '') {
      continue
    }

    if (!rawStatus) {
      parsedRows.push({
        rowNumber,
        studentName,
        studentId,
        status: null,
        error: 'Status or score is required.',
      })
      continue
    }

    if (!VALID_STATUSES.has(rawStatus as ImportMarkStatus)) {
      parsedRows.push({
        rowNumber,
        studentName,
        studentId,
        status: null,
        error: `Invalid status "${rawStatus}". Use present, absent, excused, or incomplete.`,
      })
      continue
    }

    const status = rawStatus as ImportMarkStatus

    if (status === 'present') {
      if (rawScore === '') {
        parsedRows.push({
          rowNumber,
          studentName,
          studentId,
          status: 'present',
          error: 'Score is required when status is "present".',
        })
        continue
      }
      const parsedScore = Number(rawScore)
      if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > maxScore) {
        parsedRows.push({
          rowNumber,
          studentName,
          studentId,
          status: 'present',
          error: `Score "${rawScore}" must be between 0 and ${maxScore}.`,
        })
        continue
      }
      parsedRows.push({
        rowNumber,
        studentName,
        studentId,
        status: 'present',
        score: parsedScore,
        error: null,
      })
      validEntries.push({ studentId, status: 'present', score: parsedScore })
    } else {
      if (rawScore !== '') {
        parsedRows.push({
          rowNumber,
          studentName,
          studentId,
          status,
          error: `Score must be blank when status is "${status}".`,
        })
        continue
      }
      parsedRows.push({
        rowNumber,
        studentName,
        studentId,
        status,
        score: undefined,
        error: null,
      })
      validEntries.push({ studentId, status, score: undefined })
    }
  }

  return {
    rows: parsedRows,
    validEntries,
    errorCount: parsedRows.filter((r) => r.error !== null).length,
  }
}
