import { describe, expect, it } from 'vitest'
import type { GenericDatabaseReader } from 'convex/server'
import type { DataModel, Id } from '../_generated/dataModel'
import { checkAttendanceDateAllowed, dayOfWeekFromIsoDate } from './attendanceDay'

function mockDb(
  hasSaturdaySlot: boolean,
  termRange: { startDate: string; endDate: string } | null = {
    startDate: '2026-09-01',
    endDate: '2026-12-20',
  }
): GenericDatabaseReader<DataModel> {
  return {
    get: async () => termRange,
    query: () => ({
      withIndex: () => ({
        first: async () => (hasSaturdaySlot ? { _id: 'slot_1' } : null),
      }),
    }),
  } as unknown as GenericDatabaseReader<DataModel>
}

describe('attendanceDay', () => {
  it('maps ISO dates to UTC day names', () => {
    expect(dayOfWeekFromIsoDate('2026-11-27')).toBe('Friday')
    expect(dayOfWeekFromIsoDate('2026-11-28')).toBe('Saturday')
    expect(dayOfWeekFromIsoDate('2026-11-29')).toBe('Sunday')
    expect(dayOfWeekFromIsoDate('not-a-date')).toBeNull()
  })

  it('allows weekdays Monday–Friday', async () => {
    const result = await checkAttendanceDateAllowed(mockDb(false), {
      termId: 'term_1' as Id<'terms'>,
      classSectionId: 'sec_1' as Id<'classSections'>,
      attendanceDate: '2026-11-27',
    })
    expect(result).toEqual({ allowed: true })
  })

  it('blocks Sundays', async () => {
    const result = await checkAttendanceDateAllowed(mockDb(true), {
      termId: 'term_1' as Id<'terms'>,
      classSectionId: 'sec_1' as Id<'classSections'>,
      attendanceDate: '2026-11-29',
    })
    expect(result.allowed).toBe(false)
    if (!result.allowed) expect(result.code).toBe('nonSchoolDay')
  })

  it('blocks Saturdays when the class has no Saturday timetable slot', async () => {
    const result = await checkAttendanceDateAllowed(mockDb(false), {
      termId: 'term_1' as Id<'terms'>,
      classSectionId: 'sec_1' as Id<'classSections'>,
      attendanceDate: '2026-11-28',
    })
    expect(result.allowed).toBe(false)
    if (!result.allowed) {
      expect(result.code).toBe('nonSchoolDay')
      expect(result.reason).toContain('Saturday')
    }
  })

  it('allows Saturdays when the class has Saturday lessons in the timetable', async () => {
    const result = await checkAttendanceDateAllowed(mockDb(true), {
      termId: 'term_1' as Id<'terms'>,
      classSectionId: 'sec_1' as Id<'classSections'>,
      attendanceDate: '2026-11-28',
    })
    expect(result).toEqual({ allowed: true })
  })

  it('blocks weekdays outside the active term range', async () => {
    const result = await checkAttendanceDateAllowed(mockDb(false), {
      termId: 'term_1' as Id<'terms'>,
      classSectionId: 'sec_1' as Id<'classSections'>,
      attendanceDate: '2026-12-28',
    })
    expect(result.allowed).toBe(false)
    if (!result.allowed) expect(result.reason).toContain('outside the active term')
  })
})
