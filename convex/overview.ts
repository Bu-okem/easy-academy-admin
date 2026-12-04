import { v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { query } from './_generated/server'
import { requireCapability } from './lib/access'
import { checkAttendanceDateAllowed } from './lib/attendanceDay'
import { activeYearAndTerm } from './lib/calendar'
import {
  getAllowedRegisterSectionIdsForTeacher,
  getAllowedStudentIdsForTeacher,
  getTeacherRecordForUser,
  isSystemSubjectCode,
} from './lib/formTeacher'
import { attendanceRate, change, weekOfTerm } from '../domain/overview/stats'
import { attentionItems, describeAttention, severityOf } from '../domain/overview/attention'
import { attendanceTrend as buildTrend, trendLabel } from '../domain/overview/trend'
import type { AttendanceStatus } from '../domain/attendance/ports'

/**
 * Figures for the Overview screen. Thin: the two calculations that are not a
 * plain count live in domain/overview/stats.ts.
 *
 * Every delta may be null. There is no baseline in a school's first year, and a
 * null delta means the UI omits the badge rather than inventing a comparison.
 */
export const stats = query({
  args: {},
  handler: async (ctx) => {
    await requireCapability(ctx, 'overview.view')
    const years = await ctx.db.query('academicYears').collect()
    const activeYear = years.find((year) => year.isActive)
    if (!activeYear) return null

    // "Previous" is the year immediately before the active one by name, which is
    // how academic years sort: "2025/2026" < "2026/2027".
    const previousYear = years
      .filter((year) => year._id !== activeYear._id && year.name < activeYear.name)
      .sort((a, b) => b.name.localeCompare(a.name))[0]

    const terms = (
      await ctx.db
        .query('terms')
        .withIndex('by_academic_year', (q) => q.eq('academicYearId', activeYear._id))
        .collect()
    ).sort((a, b) => a.startDate.localeCompare(b.startDate))

    const today = new Date().toISOString().slice(0, 10)
    const currentTerm =
      terms.find((term) => term.startDate <= today && today <= term.endDate) ?? terms[0]

    // --- Enrolled students, this year against last ---------------------------
    const countEnrolled = async (academicYearId: typeof activeYear._id) =>
      (
        await ctx.db
          .query('studentEnrollments')
          .withIndex('by_year', (q) => q.eq('academicYearId', academicYearId))
          .collect()
      ).length

    const enrolledStudents = await countEnrolled(activeYear._id)
    const enrolledLastYear = previousYear ? await countEnrolled(previousYear._id) : null

    // --- Teaching staff, this term against last ------------------------------
    const countTeaching = async (termId: (typeof terms)[number]['_id']) => {
      const assignments = await ctx.db
        .query('teachingAssignments')
        .withIndex('by_term', (q) => q.eq('termId', termId))
        .collect()
      const subjectIds = [...new Set(assignments.map((a) => a.subjectId))]
      const subjects = await Promise.all(subjectIds.map((id) => ctx.db.get(id)))
      const teachingSubjectIds = new Set(
        subjects.filter((s) => s && !isSystemSubjectCode(s.code)).map((s) => s!._id)
      )
      // Distinct: a teacher with four assignments is still one member of staff.
      return new Set(
        assignments.filter((a) => teachingSubjectIds.has(a.subjectId)).map((a) => a.teacherId)
      ).size
    }

    const allTerms = await ctx.db.query('terms').collect()
    const previousTerm = allTerms
      .filter((term) => currentTerm && term.endDate < currentTerm.startDate)
      .sort((a, b) => b.endDate.localeCompare(a.endDate))[0]

    const teachingStaff = currentTerm ? await countTeaching(currentTerm._id) : 0
    const teachingStaffLastTerm = previousTerm ? await countTeaching(previousTerm._id) : null

    // --- Attendance, today against the last day a register was taken ---------
    const statusesOn = async (date: string) =>
      (
        await ctx.db
          .query('attendanceRecords')
          .withIndex('by_date', (q) => q.eq('attendanceDate', date))
          .collect()
      ).map((record) => record.status)

    const todayRate = attendanceRate(await statusesOn(today))
    let previousDayRate: number | null = null
    for (let back = 1; back <= 14; back++) {
      const candidate = new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)
      const rate = attendanceRate(await statusesOn(candidate))
      if (rate !== null) {
        previousDayRate = rate
        break
      }
    }

    return {
      academicYear: activeYear.name,
      term: currentTerm?.name ?? null,
      weekOfTerm: currentTerm
        ? weekOfTerm(currentTerm.startDate, currentTerm.endDate, today)
        : null,
      enrolledStudents: {
        value: enrolledStudents,
        delta: change(enrolledStudents, enrolledLastYear),
      },
      teachingStaff: {
        value: teachingStaff,
        delta: change(teachingStaff, teachingStaffLastTerm),
      },
      attendanceToday: {
        value: todayRate,
        delta: todayRate === null ? null : change(todayRate, previousDayRate),
      },
    }
  },
})

/**
 * What needs a registrar's attention today (DESIGN.md 5.11).
 *
 * The decision about what qualifies lives in domain/overview/attention.ts. This
 * gathers the raw register state and hands back items already turned into
 * sentences, because the UI layer does not import the domain (docs/ARCHITECTURE.md).
 */
export const attention = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireCapability(ctx, 'overview.view')
    const calendar = await activeYearAndTerm(ctx)
    if (!calendar) return []
    const { activeYear, currentTerm } = calendar

    let allowedRegisterSections: Set<Id<'classSections'>> | null = null
    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
      allowedRegisterSections =
        teacher && currentTerm
          ? await getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, currentTerm._id)
          : new Set<Id<'classSections'>>()
    }

    const today = new Date().toISOString().slice(0, 10)
    const allSections = await ctx.db.query('classSections').collect()
    const sections = allowedRegisterSections
      ? allSections.filter((section) => allowedRegisterSections.has(section._id))
      : allSections
    const sectionIds = new Map(sections.map((section) => [section.sectionName, section._id]))

    const registers = (
      await Promise.all(
        sections.map(async (section) => {
          if (currentTerm) {
            const check = await checkAttendanceDateAllowed(ctx.db, {
              termId: currentTerm._id,
              classSectionId: section._id,
              attendanceDate: today,
            })
            if (!check.allowed) return null
          }

          const enrolments = await ctx.db
            .query('studentEnrollments')
            .withIndex('by_class_year', (q) =>
              q.eq('classSectionId', section._id).eq('academicYearId', activeYear._id)
            )
            .collect()

          const records = await ctx.db
            .query('attendanceRecords')
            .withIndex('by_class_date', (q) =>
              q.eq('classSectionId', section._id).eq('attendanceDate', today)
            )
            .collect()

          return {
            sectionName: section.sectionName,
            enrolled: enrolments.length,
            statuses: records.map((record) => record.status),
          }
        })
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null)

    return attentionItems(registers).map((item, index) => ({
      // Stable within a render, and the list is small and re-sorted every time.
      id: `${item.kind}-${index}`,
      kind: item.kind,
      severity: severityOf(item),
      sectionId: 'sectionName' in item ? (sectionIds.get(item.sectionName) ?? null) : null,
      ...describeAttention(item),
    }))
  },
})

/**
 * Attendance rate per school day, for the chart card (DESIGN.md 5.10).
 *
 * Reads the register by date, which is what `by_date` exists for. Days with no
 * register are dropped by the domain rather than plotted as zero.
 */
export const attendanceTrend = query({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { days = 14 }) => {
    await requireCapability(ctx, 'overview.view')
    const registers: { date: string; statuses: AttendanceStatus[] }[] = []

    for (let back = days - 1; back >= 0; back--) {
      const date = new Date()
      date.setUTCDate(date.getUTCDate() - back)
      const on = date.toISOString().slice(0, 10)

      const records = await ctx.db
        .query('attendanceRecords')
        .withIndex('by_date', (q) => q.eq('attendanceDate', on))
        .collect()

      registers.push({ date: on, statuses: records.map((record) => record.status) })
    }

    return buildTrend(registers).map((point) => ({
      ...point,
      label: trendLabel(point.date),
    }))
  },
})

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** Teacher-specific overview: today's lessons, form class register status, and taught classes/students. */
export const teacherDashboard = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireCapability(ctx, 'overview.view')
    const calendar = await activeYearAndTerm(ctx)
    if (!calendar || !calendar.currentTerm) return null

    const term = calendar.currentTerm
    const year = calendar.activeYear
    const todayDate = new Date().toISOString().slice(0, 10)
    const todayDay = DAY_NAMES[new Date().getUTCDay()] ?? 'Monday'

    const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
    const user = await ctx.db.get(viewer.userId as unknown as Id<'users'>)

    if (!teacher) {
      return {
        teacherName: user?.fullName ?? 'Teacher',
        academicYear: year.name,
        termName: term.name,
        todayDay,
        todayDate,
        taughtStudentCount: 0,
        taughtClassCount: 0,
        subjects: [] as string[],
        formClasses: [] as Array<{
          sectionId: Id<'classSections'>
          sectionName: string
          studentCount: number
          markedToday: number
          canTakeAttendanceToday: boolean
        }>,
        todayLessons: [] as Array<{
          id: Id<'timetableSlots'>
          classSectionId: Id<'classSections'>
          periodName: string
          startTime: string
          endTime: string
          subjectName: string
          sectionName: string
          classroomName: string
        }>,
      }
    }

    const [assignments, allowedStudentIds, registerSectionIds, rawSlots] = await Promise.all([
      ctx.db
        .query('teachingAssignments')
        .withIndex('by_teacher_term', (q) => q.eq('teacherId', teacher._id).eq('termId', term._id))
        .collect(),
      getAllowedStudentIdsForTeacher(ctx.db, teacher._id, year._id, term._id),
      getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, term._id),
      ctx.db
        .query('timetableSlots')
        .withIndex('prevent_teacher_collision', (q) =>
          q.eq('termId', term._id).eq('teacherId', teacher._id)
        )
        .collect(),
    ])

    const subjectNames = new Set<string>()
    const taughtSectionIds = new Set<Id<'classSections'>>(registerSectionIds)
    await Promise.all(
      assignments.map(async (assignment) => {
        const subject = await ctx.db.get(assignment.subjectId)
        if (subject && !isSystemSubjectCode(subject.code)) {
          subjectNames.add(subject.name)
          if (assignment.classSectionId) taughtSectionIds.add(assignment.classSectionId)
        }
      })
    )

    const formClasses = (
      await Promise.all(
        [...registerSectionIds].map(async (sectionId) => {
          const [section, enrollments] = await Promise.all([
            ctx.db.get(sectionId),
            ctx.db
              .query('studentEnrollments')
              .withIndex('by_class_year', (q) =>
                q.eq('classSectionId', sectionId).eq('academicYearId', year._id)
              )
              .collect(),
          ])
          if (!section) return null

          let markedToday = 0
          await Promise.all(
            enrollments.map(async (enrolment) => {
              const record = await ctx.db
                .query('attendanceRecords')
                .withIndex('unique_daily_attendance', (q) =>
                  q
                    .eq('studentId', enrolment.studentId)
                    .eq('classSectionId', sectionId)
                    .eq('attendanceDate', todayDate)
                )
                .first()
              if (record) markedToday++
            })
          )

          const dateCheck = await checkAttendanceDateAllowed(ctx.db, {
            termId: term._id,
            classSectionId: sectionId,
            attendanceDate: todayDate,
          })

          return {
            sectionId: section._id,
            sectionName: section.sectionName,
            studentCount: enrollments.length,
            markedToday,
            canTakeAttendanceToday: dateCheck.allowed,
          }
        })
      )
    )
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.sectionName.localeCompare(b.sectionName))

    const todayLessons = (
      await Promise.all(
        rawSlots
          .filter((slot) => slot.dayOfWeek === todayDay)
          .map(async (slot) => {
            const [period, subject, section, classroom] = await Promise.all([
              ctx.db.get(slot.periodId),
              ctx.db.get(slot.subjectId),
              ctx.db.get(slot.classSectionId),
              ctx.db.get(slot.classroomId),
            ])
            return {
              id: slot._id,
              classSectionId: slot.classSectionId,
              periodName: period?.name ?? 'Period',
              startTime: period?.startTime ?? '',
              endTime: period?.endTime ?? '',
              subjectName: subject?.name ?? 'Unknown subject',
              sectionName: section?.sectionName ?? 'Unknown class',
              classroomName: classroom?.name ?? 'Unknown room',
            }
          })
      )
    ).sort((a, b) => a.startTime.localeCompare(b.startTime))

    return {
      teacherName: user?.fullName ?? 'Teacher',
      academicYear: year.name,
      termName: term.name,
      todayDay,
      todayDate,
      taughtStudentCount: allowedStudentIds.size,
      taughtClassCount: taughtSectionIds.size,
      subjects: [...subjectNames].sort((a, b) => a.localeCompare(b)),
      formClasses,
      todayLessons,
    }
  },
})

/** Non-teaching staff overview: directory totals, active calendar, and today's bell schedule summary. */
export const staffDashboard = query({
  args: {},
  handler: async (ctx) => {
    await requireCapability(ctx, 'overview.view')
    const calendar = await activeYearAndTerm(ctx)
    if (!calendar || !calendar.currentTerm) return null

    const term = calendar.currentTerm
    const year = calendar.activeYear
    const todayDay = DAY_NAMES[new Date().getUTCDay()] ?? 'Monday'

    const [students, teachers, staff, families, sections, classrooms, periods, allSlots] =
      await Promise.all([
        ctx.db.query('users').withIndex('by_role', (q) => q.eq('role', 'student')).collect(),
        ctx.db.query('users').withIndex('by_role', (q) => q.eq('role', 'teacher')).collect(),
        ctx.db.query('users').withIndex('by_role', (q) => q.eq('role', 'staff')).collect(),
        ctx.db.query('users').withIndex('by_role', (q) => q.eq('role', 'parent')).collect(),
        ctx.db.query('classSections').collect(),
        ctx.db.query('classrooms').collect(),
        ctx.db.query('periods').collect(),
        ctx.db.query('timetableSlots').collect(),
      ])

    const todayLessonCount = allSlots.filter(
      (slot) => slot.termId === term._id && slot.dayOfWeek === todayDay
    ).length

    return {
      academicYear: year.name,
      termName: term.name,
      termStartDate: term.startDate,
      termEndDate: term.endDate,
      todayDay,
      todayLessonCount,
      counts: {
        students: students.length,
        teachers: teachers.length,
        staff: staff.length,
        families: families.length,
        sections: sections.length,
        classrooms: classrooms.length,
      },
      periods: [...periods]
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .map((period) => ({
          id: period._id,
          name: period.name,
          startTime: period.startTime,
          endTime: period.endTime,
          isBreak: period.isBreak,
        })),
    }
  },
})
