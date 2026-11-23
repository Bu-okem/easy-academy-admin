import type { Doc, Id } from '../_generated/dataModel'
import type { DatabaseReader, DatabaseWriter } from '../_generated/server'

export const FORM_TEACHER_SUBJECT_CODE = 'FORM'
export const REGISTER_DELEGATE_SUBJECT_CODE = 'REG_DELEGATE'

export function isSystemSubjectCode(code?: string | null): boolean {
  return code === FORM_TEACHER_SUBJECT_CODE || code === REGISTER_DELEGATE_SUBJECT_CODE
}

async function getSubjectIdByCode(db: DatabaseReader, code: string): Promise<Id<'subjects'> | null> {
  const subject = await db
    .query('subjects')
    .withIndex('by_code', (q) => q.eq('code', code))
    .first()
  return subject?._id ?? null
}

async function ensureSubjectByCode(
  db: DatabaseWriter,
  code: string,
  name: string
): Promise<Id<'subjects'>> {
  const existing = await getSubjectIdByCode(db, code)
  if (existing) return existing
  return await db.insert('subjects', { name, code })
}

/**
 * Looks up the form teacher assigned to a class section in a term.
 * Stored as a teachingAssignment pointing to the hidden `FORM` subject so
 * teachers without a form class (e.g. part-time or specialist staff) need no link.
 */
export async function getFormTeacherForSection(
  db: DatabaseReader,
  classSectionId: Id<'classSections'>,
  termId: Id<'terms'>
): Promise<{ id: Id<'teachers'>; name: string } | null> {
  const formSubjectId = await getSubjectIdByCode(db, FORM_TEACHER_SUBJECT_CODE)
  if (!formSubjectId) return null

  const assignments = await db
    .query('teachingAssignments')
    .withIndex('by_class_term', (q) => q.eq('classSectionId', classSectionId).eq('termId', termId))
    .collect()

  const match = assignments.find((row) => row.subjectId === formSubjectId)
  if (!match) return null

  const teacher = await db.get(match.teacherId)
  if (!teacher) return null
  const user = await db.get(teacher.userId)
  return { id: teacher._id, name: user?.fullName ?? 'Unknown teacher' }
}

/** Looks up substitute teachers granted attendance permission for a class section in a term. */
export async function getRegisterDelegatesForSection(
  db: DatabaseReader,
  classSectionId: Id<'classSections'>,
  termId: Id<'terms'>
): Promise<Array<{ id: Id<'teachers'>; name: string }>> {
  const delegateSubjectId = await getSubjectIdByCode(db, REGISTER_DELEGATE_SUBJECT_CODE)
  if (!delegateSubjectId) return []

  const assignments = await db
    .query('teachingAssignments')
    .withIndex('by_class_term', (q) => q.eq('classSectionId', classSectionId).eq('termId', termId))
    .collect()

  const delegates = await Promise.all(
    assignments
      .filter((row) => row.subjectId === delegateSubjectId)
      .map(async (row) => {
        const teacher = await db.get(row.teacherId)
        if (!teacher) return null
        const user = await db.get(teacher.userId)
        return { id: teacher._id, name: user?.fullName ?? 'Unknown teacher' }
      })
  )

  return delegates
    .filter((item): item is { id: Id<'teachers'>; name: string } => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Returns the `FORM` subject ID, creating it if it does not exist yet. */
export async function ensureFormTeacherSubject(db: DatabaseWriter): Promise<Id<'subjects'>> {
  return await ensureSubjectByCode(db, FORM_TEACHER_SUBJECT_CODE, 'Form Teacher')
}

/** Returns the `REG_DELEGATE` subject ID, creating it if it does not exist yet. */
export async function ensureRegisterDelegateSubject(db: DatabaseWriter): Promise<Id<'subjects'>> {
  return await ensureSubjectByCode(db, REGISTER_DELEGATE_SUBJECT_CODE, 'Attendance Delegate')
}

export async function getTeacherRecordForUser(
  db: DatabaseReader,
  userId: Id<'users'>
): Promise<Doc<'teachers'> | null> {
  return await db
    .query('teachers')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .first()
}

/**
 * Class sections a teacher may view and mark attendance for:
 * their form class(es) plus any class where an admin granted substitute permission.
 */
export async function getAllowedRegisterSectionIdsForTeacher(
  db: DatabaseReader,
  teacherId: Id<'teachers'>,
  termId: Id<'terms'>
): Promise<Set<Id<'classSections'>>> {
  const [formSubjectId, delegateSubjectId, assignments] = await Promise.all([
    getSubjectIdByCode(db, FORM_TEACHER_SUBJECT_CODE),
    getSubjectIdByCode(db, REGISTER_DELEGATE_SUBJECT_CODE),
    db
      .query('teachingAssignments')
      .withIndex('by_teacher_term', (q) => q.eq('teacherId', teacherId).eq('termId', termId))
      .collect(),
  ])

  const allowed = new Set<Id<'classSections'>>()
  for (const row of assignments) {
    if (!row.classSectionId) continue
    if (
      (formSubjectId && row.subjectId === formSubjectId) ||
      (delegateSubjectId && row.subjectId === delegateSubjectId)
    ) {
      allowed.add(row.classSectionId)
    }
  }
  return allowed
}

/**
 * Students a teacher may view: students in their form class, students in classes
 * they teach, and students enrolled in specialist subjects they teach.
 */
export async function getAllowedStudentIdsForTeacher(
  db: DatabaseReader,
  teacherId: Id<'teachers'>,
  academicYearId: Id<'academicYears'>,
  termId: Id<'terms'>
): Promise<Set<Id<'students'>>> {
  const assignments = await db
    .query('teachingAssignments')
    .withIndex('by_teacher_term', (q) => q.eq('teacherId', teacherId).eq('termId', termId))
    .collect()

  const sectionIds = new Set<Id<'classSections'>>()
  const specialistSubjectIds = new Set<Id<'subjects'>>()

  for (const row of assignments) {
    if (row.classSectionId) {
      sectionIds.add(row.classSectionId)
    } else {
      specialistSubjectIds.add(row.subjectId)
    }
  }

  const allowedStudents = new Set<Id<'students'>>()

  await Promise.all(
    [...sectionIds].map(async (sectionId) => {
      const enrollments = await db
        .query('studentEnrollments')
        .withIndex('by_class_year', (q) =>
          q.eq('classSectionId', sectionId).eq('academicYearId', academicYearId)
        )
        .collect()
      for (const enrollment of enrollments) {
        allowedStudents.add(enrollment.studentId)
      }
    })
  )

  if (specialistSubjectIds.size > 0) {
    const subjectEnrollments = await db.query('studentSubjectEnrollments').collect()
    for (const enrollment of subjectEnrollments) {
      if (enrollment.termId === termId && specialistSubjectIds.has(enrollment.subjectId)) {
        allowedStudents.add(enrollment.studentId)
      }
    }
  }

  return allowedStudents
}
