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
 * Students a teacher is responsible for:
 * 1. All students in their Form Class(es) or classes where they hold substitute register permission.
 * 2. Students enrolled in the specific subject(s) the teacher teaches (scoped to the assigned class
 *    section when the teachingAssignment specifies one; falls back to the full section only if no
 *    per-subject enrollments exist for that subject in the term).
 */
export async function getAllowedStudentIdsForTeacher(
  db: DatabaseReader,
  teacherId: Id<'teachers'>,
  academicYearId: Id<'academicYears'>,
  termId: Id<'terms'>
): Promise<Set<Id<'students'>>> {
  const [formSubjectId, delegateSubjectId, assignments] = await Promise.all([
    getSubjectIdByCode(db, FORM_TEACHER_SUBJECT_CODE),
    getSubjectIdByCode(db, REGISTER_DELEGATE_SUBJECT_CODE),
    db
      .query('teachingAssignments')
      .withIndex('by_teacher_term', (q) => q.eq('teacherId', teacherId).eq('termId', termId))
      .collect(),
  ])

  const formSectionIds = new Set<Id<'classSections'>>()
  const subjectAssignments: Array<{
    subjectId: Id<'subjects'>
    classSectionId?: Id<'classSections'>
  }> = []

  for (const row of assignments) {
    const isFormOrDelegate =
      (formSubjectId && row.subjectId === formSubjectId) ||
      (delegateSubjectId && row.subjectId === delegateSubjectId)
    if (isFormOrDelegate) {
      if (row.classSectionId) formSectionIds.add(row.classSectionId)
    } else {
      subjectAssignments.push({
        subjectId: row.subjectId,
        classSectionId: row.classSectionId,
      })
    }
  }

  const allowedStudents = new Set<Id<'students'>>()

  // 1. All students in form / substitute register sections.
  await Promise.all(
    [...formSectionIds].map(async (sectionId) => {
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

  if (subjectAssignments.length === 0) return allowedStudents

  // 2. Students enrolled in the teacher's taught subjects (intersected with assigned class sections).
  const sectionRosterCache = new Map<Id<'classSections'>, Set<Id<'students'>>>()
  const getSectionRoster = async (sectionId: Id<'classSections'>) => {
    const cached = sectionRosterCache.get(sectionId)
    if (cached) return cached
    const enrollments = await db
      .query('studentEnrollments')
      .withIndex('by_class_year', (q) =>
        q.eq('classSectionId', sectionId).eq('academicYearId', academicYearId)
      )
      .collect()
    const set = new Set(enrollments.map((e) => e.studentId))
    sectionRosterCache.set(sectionId, set)
    return set
  }

  const taughtSubjectIds = new Set(subjectAssignments.map((a) => a.subjectId))
  const studentsBySubject = new Map<Id<'subjects'>, Set<Id<'students'>>>()

  const allSubjectEnrollments = await db.query('studentSubjectEnrollments').collect()
  for (const enrollment of allSubjectEnrollments) {
    if (enrollment.termId === termId && taughtSubjectIds.has(enrollment.subjectId)) {
      let set = studentsBySubject.get(enrollment.subjectId)
      if (!set) {
        set = new Set<Id<'students'>>()
        studentsBySubject.set(enrollment.subjectId, set)
      }
      set.add(enrollment.studentId)
    }
  }

  for (const assignment of subjectAssignments) {
    const subjectStudents = studentsBySubject.get(assignment.subjectId)
    if (assignment.classSectionId) {
      const sectionStudents = await getSectionRoster(assignment.classSectionId)
      const enrolledInSectionSubject = subjectStudents
        ? [...sectionStudents].filter((id) => subjectStudents.has(id))
        : []
      if (enrolledInSectionSubject.length > 0) {
        for (const studentId of enrolledInSectionSubject) {
          allowedStudents.add(studentId)
        }
      } else {
        // Fallback when per-subject enrollments are not populated for this subject in this section.
        for (const studentId of sectionStudents) {
          allowedStudents.add(studentId)
        }
      }
    } else if (subjectStudents) {
      for (const studentId of subjectStudents) {
        allowedStudents.add(studentId)
      }
    }
  }

  return allowedStudents
}
