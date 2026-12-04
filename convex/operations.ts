import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { mutation, query } from './_generated/server'
import { requireCapability } from './lib/access'
import { checkAttendanceDateAllowed } from './lib/attendanceDay'
import { activeTerm } from './lib/calendar'
import {
  getAllowedRegisterSectionIdsForTeacher,
  getAllowedStudentIdsForTeacher,
  getFormTeacherForSection,
  getTeacherRecordForUser,
} from './lib/formTeacher'
import { convexAttendanceRepository } from './adapters/attendance'
import { convexBehaviorRepository } from './adapters/behavior'
import { asId } from '../domain/ids'
import {
  describeRegisterProblem,
  recordClassRegister,
} from '../domain/attendance/recordClassRegister'
import { describeBehaviorProblem, recordBehavior } from '../domain/behavior/recordBehavior'

const status = v.union(
  v.literal('present'),
  v.literal('absent'),
  v.literal('late'),
  v.literal('excused')
)

/**
 * One class's register for one day: everyone enrolled, and whatever has already
 * been recorded for them. Students with no entry come back with a null status,
 * which the screen shows as not yet marked rather than as present.
 */
export const registerSections = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const allSections = await ctx.db.query('classSections').collect()
    const sorted = [...allSections].sort((a, b) => a.sectionName.localeCompare(b.sectionName))

    if (viewer.role !== 'teacher') {
      return sorted.map((section) => ({ id: section._id, name: section.sectionName }))
    }

    const term = await activeTerm(ctx)
    const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
    if (!term || !teacher) return []

    const allowed = await getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, term._id)
    return sorted
      .filter((section) => allowed.has(section._id))
      .map((section) => ({ id: section._id, name: section.sectionName }))
  },
})

export const register = query({
  args: {
    classSectionId: v.optional(v.id('classSections')),
    attendanceDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const term = await activeTerm(ctx)
    if (!term) return null

    const allSections = (await ctx.db.query('classSections').collect()).sort((a, b) =>
      a.sectionName.localeCompare(b.sectionName)
    )

    let section = args.classSectionId ? await ctx.db.get(args.classSectionId) : allSections[0] ?? null

    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
      if (!teacher) return null
      const allowed = await getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, term._id)
      if (args.classSectionId) {
        if (!allowed.has(args.classSectionId)) {
          throw new ConvexError({
            code: 'forbidden',
            message: 'You can only view the register for your form class or classes you have substitute permission for.',
          })
        }
      } else {
        section = allSections.find((item) => allowed.has(item._id)) ?? null
      }
    }

    if (!section) return null

    const attendanceDate = args.attendanceDate ?? new Date().toISOString().slice(0, 10)

    const enrolments = await ctx.db
      .query('studentEnrollments')
      .withIndex('by_class_year', (q) =>
        q.eq('classSectionId', section._id).eq('academicYearId', term.academicYearId)
      )
      .collect()

    const students = await Promise.all(
      enrolments.map(async (enrolment) => {
        const student = await ctx.db.get(enrolment.studentId)
        const user = student ? await ctx.db.get(student.userId) : null

        const record = await ctx.db
          .query('attendanceRecords')
          .withIndex('unique_daily_attendance', (q) =>
            q
              .eq('studentId', enrolment.studentId)
              .eq('classSectionId', section._id)
              .eq('attendanceDate', attendanceDate)
          )
          .first()

        return {
          studentId: enrolment.studentId,
          fullName: user?.fullName ?? 'Unknown student',
          status: record?.status ?? null,
          remarks: record?.remarks ?? null,
        }
      })
    )

    const [formTeacher, dateCheck] = await Promise.all([
      getFormTeacherForSection(ctx.db, section._id, term._id),
      checkAttendanceDateAllowed(ctx.db, {
        termId: term._id,
        classSectionId: section._id,
        attendanceDate,
      }),
    ])

    const viewerTeacher =
      viewer.role === 'teacher'
        ? await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
        : null

    return {
      section: { id: section._id, name: section.sectionName },
      term: { id: term._id, name: term.name, startDate: term.startDate, endDate: term.endDate },
      attendanceDate,
      formTeacher,
      viewerTeacherId: viewerTeacher?._id ?? null,
      attendanceBlockedReason: dateCheck.allowed ? null : dateCheck.reason,
      alreadyTaken: students.some((student) => student.status !== null),
      students: students.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    }
  },
})

/**
 * Takes a whole class register. Thin adapter - the all-or-nothing rule and the
 * date checks live in domain/attendance/recordClassRegister.ts.
 *
 * Convex mutations are transactional, which is what lets the domain promise that
 * a refusal leaves nothing behind.
 */
export const takeRegister = mutation({
  args: {
    classSectionId: v.id('classSections'),
    teacherId: v.id('teachers'),
    attendanceDate: v.string(),
    entries: v.array(
      v.object({
        studentId: v.id('students'),
        status,
        remarks: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const term = await activeTerm(ctx)
    if (!term) throw new ConvexError({ code: 'noActiveTerm', message: 'No term is active.' })

    const [section, teacherRecord] = await Promise.all([
      ctx.db.get(args.classSectionId),
      ctx.db.get(args.teacherId),
    ])
    if (!section) {
      throw new ConvexError({ code: 'sectionNotFound', message: 'Class section not found.' })
    }
    if (!teacherRecord) {
      throw new ConvexError({ code: 'teacherNotFound', message: 'Teacher record not found.' })
    }

    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
      const allowed = teacher
        ? await getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, term._id)
        : new Set()
      if (!teacher || !allowed.has(args.classSectionId)) {
        throw new ConvexError({
          code: 'forbidden',
          message: 'Only the form teacher or an authorized substitute can mark attendance for this class.',
        })
      }
      if (args.teacherId !== teacher._id) {
        throw new ConvexError({
          code: 'forbidden',
          message: 'Teachers must submit the register under their own teacher profile.',
        })
      }
    }

    const sectionEnrollments = await ctx.db
      .query('studentEnrollments')
      .withIndex('by_class_year', (q) =>
        q.eq('classSectionId', args.classSectionId).eq('academicYearId', term.academicYearId)
      )
      .collect()
    const enrolledIds = new Set(sectionEnrollments.map((row) => row.studentId))
    if (args.entries.some((entry) => !enrolledIds.has(entry.studentId))) {
      throw new ConvexError({
        code: 'notEnrolledInClass',
        message: 'Every student on the register must be enrolled in this class.',
      })
    }

    const dateCheck = await checkAttendanceDateAllowed(ctx.db, {
      termId: term._id,
      classSectionId: args.classSectionId,
      attendanceDate: args.attendanceDate,
    })
    if (!dateCheck.allowed) {
      throw new ConvexError({
        code: dateCheck.code,
        message: dateCheck.reason,
      })
    }

    const result = await recordClassRegister(convexAttendanceRepository(ctx.db), {
      classSectionId: asId(args.classSectionId),
      teacherId: asId(args.teacherId),
      termId: asId(term._id),
      attendanceDate: args.attendanceDate,
      entries: args.entries.map((entry) => ({
        studentId: asId(entry.studentId),
        status: entry.status,
        remarks: entry.remarks,
      })),
    })

    if (!result.ok) {
      throw new ConvexError({
        code: result.error.kind,
        message: describeRegisterProblem(result.error),
      })
    }

    return result.value
  },
})

/**
 * Behaviour records (merits and demerits) for the active term, optionally
 * scoped to one class section.
 */
export const behavior = query({
  args: { classSectionId: v.optional(v.id('classSections')) },
  handler: async (ctx, { classSectionId }) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const term = await activeTerm(ctx)
    if (!term) return null

    let allowedStudentIds: Set<Id<'students'>> | null = null
    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
      allowedStudentIds = teacher
        ? await getAllowedStudentIdsForTeacher(ctx.db, teacher._id, term.academicYearId, term._id)
        : new Set<Id<'students'>>()
    }

    const rawEnrolments = classSectionId
      ? await ctx.db
          .query('studentEnrollments')
          .withIndex('by_class_year', (q) =>
            q.eq('classSectionId', classSectionId).eq('academicYearId', term.academicYearId)
          )
          .collect()
      : await ctx.db
          .query('studentEnrollments')
          .withIndex('by_year', (q) => q.eq('academicYearId', term.academicYearId))
          .collect()

    const enrolments = allowedStudentIds
      ? rawEnrolments.filter((enrolment) => allowedStudentIds!.has(enrolment.studentId))
      : rawEnrolments

    const studentMap = new Map<
      string,
      { id: (typeof enrolments)[number]['studentId']; fullName: string; sectionName: string }
    >()

    await Promise.all(
      enrolments.map(async (enrolment) => {
        if (studentMap.has(enrolment.studentId)) return
        const [student, section] = await Promise.all([
          ctx.db.get(enrolment.studentId),
          ctx.db.get(enrolment.classSectionId),
        ])
        const user = student ? await ctx.db.get(student.userId) : null
        studentMap.set(enrolment.studentId, {
          id: enrolment.studentId,
          fullName: user?.fullName ?? 'Unknown student',
          sectionName: section?.sectionName ?? 'Unknown class',
        })
      })
    )

    const students = [...studentMap.values()].sort((a, b) => a.fullName.localeCompare(b.fullName))

    const rawRecords = (
      await Promise.all(
        students.map((student) =>
          ctx.db
            .query('behaviorRecords')
            .withIndex('by_student_term', (q) =>
              q.eq('studentId', student.id).eq('termId', term._id)
            )
            .collect()
        )
      )
    ).flat()

    const records = await Promise.all(
      rawRecords.map(async (record) => {
        const studentInfo = studentMap.get(record.studentId)
        const teacher = await ctx.db.get(record.teacherId)
        const teacherUser = teacher ? await ctx.db.get(teacher.userId) : null

        return {
          id: record._id,
          studentId: record.studentId,
          studentName: studentInfo?.fullName ?? 'Unknown student',
          sectionName: studentInfo?.sectionName ?? 'Unknown class',
          teacherName: teacherUser?.fullName ?? 'Unknown teacher',
          type: record.type,
          severityLevel: record.severityLevel,
          description: record.description,
          incidentDate: record.incidentDate,
          actionTaken: record.actionTaken ?? null,
        }
      })
    )

    return {
      term: { id: term._id, name: term.name, startDate: term.startDate, endDate: term.endDate },
      students,
      records: records.sort(
        (a, b) =>
          b.incidentDate.localeCompare(a.incidentDate) ||
          a.studentName.localeCompare(b.studentName)
      ),
    }
  },
})

/** Logs a merit or demerit incident for a student in the active term. */
export const logBehavior = mutation({
  args: {
    studentId: v.id('students'),
    teacherId: v.id('teachers'),
    type: v.union(v.literal('merit'), v.literal('demerit')),
    severityLevel: v.number(),
    description: v.string(),
    incidentDate: v.string(),
    actionTaken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const term = await activeTerm(ctx)
    if (!term) throw new ConvexError({ code: 'noActiveTerm', message: 'No term is active.' })

    const [student, teacherRecord] = await Promise.all([
      ctx.db.get(args.studentId),
      ctx.db.get(args.teacherId),
    ])
    if (!student) {
      throw new ConvexError({ code: 'studentNotFound', message: 'Student record not found.' })
    }
    if (!teacherRecord) {
      throw new ConvexError({ code: 'teacherNotFound', message: 'Teacher record not found.' })
    }

    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(ctx.db, viewer.userId as unknown as Id<'users'>)
      const allowedStudents = teacher
        ? await getAllowedStudentIdsForTeacher(ctx.db, teacher._id, term.academicYearId, term._id)
        : new Set<Id<'students'>>()
      if (!teacher || !allowedStudents.has(args.studentId)) {
        throw new ConvexError({
          code: 'forbidden',
          message: 'You can only record behaviour for students you are responsible for.',
        })
      }
      if (args.teacherId !== teacher._id) {
        throw new ConvexError({
          code: 'forbidden',
          message: 'Teachers must record behaviour under their own teacher profile.',
        })
      }
    }

    const result = await recordBehavior(convexBehaviorRepository(ctx.db), {
      studentId: asId(args.studentId),
      teacherId: asId(args.teacherId),
      termId: asId(term._id),
      type: args.type,
      severityLevel: args.severityLevel,
      description: args.description,
      incidentDate: args.incidentDate,
      actionTaken: args.actionTaken,
    })

    if (!result.ok) {
      throw new ConvexError({
        code: result.error.kind,
        message: describeBehaviorProblem(result.error),
      })
    }

    return result.value.id
  },
})
