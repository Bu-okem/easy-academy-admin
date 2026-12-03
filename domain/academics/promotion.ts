import type { AcademicYearId, ClassSectionId, StudentId } from '../ids'
import { err, ok, type Result } from '../result'

export interface PromotionInput {
  sourceYearId: AcademicYearId
  targetYearId: AcademicYearId
  sourceSectionId: ClassSectionId
  targetSectionId: ClassSectionId
  selectedStudentIds: readonly StudentId[]
  enrolledInSourceIds: readonly StudentId[]
  alreadyEnrolledInTargetIds: readonly StudentId[]
}

export interface PromotionPlan {
  toEnroll: StudentId[]
  skippedAlreadyEnrolled: number
}

export type PromotionProblem =
  | { kind: 'sameAcademicYear' }
  | { kind: 'noStudentsSelected' }
  | { kind: 'noneEligibleInSource' }

/**
 * Computes which students can be promoted/rolled over from one academic year's
 * class section into a target academic year's class section, skipping anyone
 * already enrolled in the target academic year.
 */
export function planClassPromotion(
  input: PromotionInput
): Result<PromotionPlan, PromotionProblem> {
  if (input.sourceYearId === input.targetYearId) {
    return err({ kind: 'sameAcademicYear' })
  }

  const distinctSelected = [...new Set(input.selectedStudentIds)]
  if (distinctSelected.length === 0) {
    return err({ kind: 'noStudentsSelected' })
  }

  const sourceSet = new Set(input.enrolledInSourceIds)
  const targetSet = new Set(input.alreadyEnrolledInTargetIds)

  const eligible = distinctSelected.filter((id) => sourceSet.has(id))
  if (eligible.length === 0) {
    return err({ kind: 'noneEligibleInSource' })
  }

  const toEnroll: StudentId[] = []
  let skippedAlreadyEnrolled = 0
  for (const studentId of eligible) {
    if (targetSet.has(studentId)) {
      skippedAlreadyEnrolled++
    } else {
      toEnroll.push(studentId)
    }
  }

  return ok({ toEnroll, skippedAlreadyEnrolled })
}

export function describePromotionProblem(problem: PromotionProblem): string {
  switch (problem.kind) {
    case 'sameAcademicYear':
      return 'Source and target academic years must be different.'
    case 'noStudentsSelected':
      return 'Select at least one student to promote.'
    case 'noneEligibleInSource':
      return 'None of the selected students are enrolled in the source class for that year.'
  }
}
