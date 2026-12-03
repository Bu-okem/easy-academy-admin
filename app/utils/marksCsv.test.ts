import { describe, expect, it } from 'vitest'
import { parseMarksCsv } from './marksCsv'

const roster = [
  { studentId: 's1', fullName: 'Adaeze Okonkwo' },
  { studentId: 's2', fullName: 'Tunde Adebayo' },
  { studentId: 's3', fullName: 'Chidi Eze' },
]

describe('parseMarksCsv', () => {
  it('parses 3-column CSV with headers and mixed statuses', () => {
    const csv = [
      'Student Name,Status,Score',
      'Adaeze Okonkwo,present,86.5',
      'Tunde Adebayo,absent,',
      'chidi eze,excused,',
    ].join('\n')

    const res = parseMarksCsv(csv, roster, 100)
    expect(res.errorCount).toBe(0)
    expect(res.validEntries).toEqual([
      { studentId: 's1', status: 'present', score: 86.5 },
      { studentId: 's2', status: 'absent', score: undefined },
      { studentId: 's3', status: 'excused', score: undefined },
    ])
  })

  it('supports 2-column Student Name, Score CSV defaulting status to present', () => {
    const csv = ['Student Name,Score', 'Adaeze Okonkwo,74', 'Tunde Adebayo,absent'].join('\n')

    const res = parseMarksCsv(csv, roster, 100)
    expect(res.errorCount).toBe(0)
    expect(res.validEntries).toEqual([
      { studentId: 's1', status: 'present', score: 74 },
      { studentId: 's2', status: 'absent', score: undefined },
    ])
  })

  it('flags out-of-range scores, unknown students, duplicates, and scores on absent students', () => {
    const csv = [
      'Student Name,Status,Score',
      'Adaeze Okonkwo,present,105',
      'Unknown Kid,present,50',
      'Tunde Adebayo,absent,40',
      'Chidi Eze,present,80',
      'Chidi Eze,present,85',
    ].join('\n')

    const res = parseMarksCsv(csv, roster, 100)
    expect(res.errorCount).toBe(4)
    expect(res.validEntries).toEqual([{ studentId: 's3', status: 'present', score: 80 }])
  })
})
