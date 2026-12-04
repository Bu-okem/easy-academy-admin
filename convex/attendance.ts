import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { mutation } from './_generated/server'
import { requireCapability } from './lib/access'
import { checkAttendanceDateAllowed } from './lib/attendanceDay'
import { activeTerm } from './lib/calendar'
import { getAllowedRegisterSectionIdsForTeacher, getTeacherRecordForUser } from './lib/formTeacher'
import { convexAttendanceRepository } from './adapters/attendance'
import { asId } from '../domain/ids'
import {
  describeAttendanceProblem,
  recordAttendance,
} from '../domain/attendance/recordAttendance'

/**
 * Thin adapter: validate, build the repository, call the domain, translate the
 * result. No attendance rule lives in this file - see domain/attendance.
 */
export const record = mutation({
  args: {
    studentId: v.id('students'),
    classSectionId: v.id('classSections'),
    teacherId: v.id('teachers'),
    termId: v.id('terms'),
    attendanceDate: v.string(),
    status: v.union(
      v.literal('present'),
      v.literal('absent'),
      v.literal('late'),
      v.literal('excused')
    ),
    remarks: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, 'register.take')
    const currentTerm = await activeTerm(ctx)
    if (!currentTerm || currentTerm._id !== args.termId) {
      throw new ConvexError({
        code: 'inactiveTerm',
        message: 'Attendance can only be recorded for the active term.',
      })
    }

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

    const enrollment = await ctx.db
      .query('studentEnrollments')
      .withIndex('by_student_year', (q) =>
        q.eq('studentId', args.studentId).eq('academicYearId', currentTerm.academicYearId)
      )
      .first()
    if (!enrollment || enrollment.classSectionId !== args.classSectionId) {
      throw new ConvexError({
        code: 'notEnrolledInClass',
        message: 'That student is not enrolled in this class for the active academic year.',
      })
    }

    if (viewer.role === 'teacher') {
      const teacher = await getTeacherRecordForUser(
        ctx.db,
        viewer.userId as unknown as Id<'users'>
      )
      const allowed = teacher
        ? await getAllowedRegisterSectionIdsForTeacher(ctx.db, teacher._id, currentTerm._id)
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
          message: 'Teachers must record attendance under their own teacher profile.',
        })
      }
    }
    const dateCheck = await checkAttendanceDateAllowed(ctx.db, {
      termId: currentTerm._id,
      classSectionId: args.classSectionId,
      attendanceDate: args.attendanceDate,
    })
    if (!dateCheck.allowed) {
      throw new ConvexError({
        code: dateCheck.code,
        message: dateCheck.reason,
      })
    }

    const result = await recordAttendance(convexAttendanceRepository(ctx.db), {
      studentId: asId(args.studentId),
      classSectionId: asId(args.classSectionId),
      teacherId: asId(args.teacherId),
      termId: asId(args.termId),
      attendanceDate: args.attendanceDate,
      status: args.status,
      remarks: args.remarks,
    })

    if (!result.ok) {
      throw new ConvexError({
        code: result.error.kind,
        message: describeAttendanceProblem(result.error),
      })
    }

    return { outcome: result.value.outcome, recordId: result.value.record.id }
  },
})
