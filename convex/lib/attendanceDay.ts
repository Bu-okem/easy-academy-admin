import type { GenericDatabaseReader } from 'convex/server'
import type { DataModel, Id } from '../_generated/dataModel'
import { isIsoDate, isWithin } from '../../domain/dates'

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

export type DayName = (typeof DAY_NAMES)[number]

/** Resolves a YYYY-MM-DD ISO date to its UTC weekday name, or null if invalid. */
export function dayOfWeekFromIsoDate(isoDate: string): DayName | null {
  if (!isIsoDate(isoDate)) return null
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number]
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return DAY_NAMES[utcDay] ?? null
}

/** Returns true if the given class section has at least one Saturday lesson in the term. */
export async function hasSaturdayTimetable(
  db: GenericDatabaseReader<DataModel>,
  termId: Id<'terms'>,
  classSectionId: Id<'classSections'>
): Promise<boolean> {
  const slot = await db
    .query('timetableSlots')
    .withIndex('prevent_class_collision', (q) =>
      q.eq('termId', termId).eq('classSectionId', classSectionId).eq('dayOfWeek', 'Saturday')
    )
    .first()
  return slot !== null
}

export type AttendanceDateCheck =
  | { allowed: true }
  | { allowed: false; code: 'nonSchoolDay'; reason: string }

/**
 * Attendance is allowed Monday–Friday, and on Saturday only when the class
 * section has at least one Saturday lesson scheduled on the timetable for the term.
 * Sundays are never valid attendance days.
 */
export async function checkAttendanceDateAllowed(
  db: GenericDatabaseReader<DataModel>,
  params: {
    termId: Id<'terms'>
    classSectionId: Id<'classSections'>
    attendanceDate: string
  }
): Promise<AttendanceDateCheck> {
  const day = dayOfWeekFromIsoDate(params.attendanceDate)
  if (!day) {
    // Let the domain validator report invalidDate with its standard message.
    const term = await db.get(params.termId)
  if (term && !isWithin(params.attendanceDate, term.startDate, term.endDate)) {
    return {
      allowed: false,
      code: 'nonSchoolDay',
      reason: `${params.attendanceDate} falls outside the active term (${term.startDate} to ${term.endDate}).`,
    }
  }

  return { allowed: true }
  }

  if (day === 'Sunday') {
    return {
      allowed: false,
      code: 'nonSchoolDay',
      reason: 'Attendance cannot be taken on Sundays.',
    }
  }

  if (day === 'Saturday') {
    const hasSaturday = await hasSaturdayTimetable(db, params.termId, params.classSectionId)
    if (!hasSaturday) {
      return {
        allowed: false,
        code: 'nonSchoolDay',
        reason:
          'Attendance cannot be taken on Saturdays unless Saturday lessons are included in the timetable for this class.',
      }
    }
  }

  const term = await db.get(params.termId)
  if (term && !isWithin(params.attendanceDate, term.startDate, term.endDate)) {
    return {
      allowed: false,
      code: 'nonSchoolDay',
      reason: `${params.attendanceDate} falls outside the active term (${term.startDate} to ${term.endDate}).`,
    }
  }

  return { allowed: true }
}
