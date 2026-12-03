import { describe, expect, it } from 'vitest'
import { asId } from '../ids'
import { describePromotionProblem, planClassPromotion } from './promotion'

const y1 = asId<'academicYears'>('year_1')
const y2 = asId<'academicYears'>('year_2')
const s1 = asId<'classSections'>('sec_1')
const s2 = asId<'classSections'>('sec_2')
const stA = asId<'students'>('stu_a')
const stB = asId<'students'>('stu_b')
const stC = asId<'students'>('stu_c')

describe('planClassPromotion', () => {
  it('refuses promoting within the same academic year', () => {
    const result = planClassPromotion({
      sourceYearId: y1,
      targetYearId: y1,
      sourceSectionId: s1,
      targetSectionId: s2,
      selectedStudentIds: [stA],
      enrolledInSourceIds: [stA],
      alreadyEnrolledInTargetIds: [],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(describePromotionProblem(result.error)).toContain('different')
  })

  it('refuses empty selection', () => {
    const result = planClassPromotion({
      sourceYearId: y1,
      targetYearId: y2,
      sourceSectionId: s1,
      targetSectionId: s2,
      selectedStudentIds: [],
      enrolledInSourceIds: [stA],
      alreadyEnrolledInTargetIds: [],
    })
    expect(result).toEqual({ ok: false, error: { kind: 'noStudentsSelected' } })
  })

  it('skips students already enrolled in the target year and deduplicates selections', () => {
    const result = planClassPromotion({
      sourceYearId: y1,
      targetYearId: y2,
      sourceSectionId: s1,
      targetSectionId: s2,
      selectedStudentIds: [stA, stA, stB, stC],
      enrolledInSourceIds: [stA, stB],
      alreadyEnrolledInTargetIds: [stB],
    })
    expect(result).toEqual({
      ok: true,
      value: {
        toEnroll: [stA],
        skippedAlreadyEnrolled: 1,
      },
    })
  })
})
