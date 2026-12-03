<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'

const props = defineProps<{
  years: ReadonlyArray<{ id: Id<'academicYears'>; name: string; isActive: boolean }>
  sections: ReadonlyArray<{ id: Id<'classSections'>; name: string }>
}>()

const open = defineModel<boolean>('open', { required: true })

const convexClient = useConvexClient()
const { mutate: promoteStudents, isPending } = useConvexMutation(api.academics.promoteStudents)

const sourceYearId = ref('')
const targetYearId = ref('')
const sourceSectionId = ref('')
const targetSectionId = ref('')

interface RosterRow {
  studentId: Id<'students'>
  fullName: string
  alreadyInTarget: boolean
}

const roster = ref<RosterRow[]>([])
const loadingRoster = ref(false)
const selectedStudentIds = ref<string[]>([])
const problem = ref<string | null>(null)
const summary = ref<{ promoted: number; skipped: number } | null>(null)

const yearOptions = computed(() =>
  props.years.map((year) => ({
    value: year.id,
    label: year.isActive ? `${year.name} (Active)` : year.name,
  }))
)

const sectionOptions = computed(() =>
  props.sections.map((section) => ({ value: section.id, label: section.name }))
)

watch(open, (isOpen) => {
  if (!isOpen) return
  problem.value = null
  summary.value = null

  const active = props.years.find((y) => y.isActive)
  const newest = props.years[0]
  const other = props.years.find((y) => y.id !== (active?.id ?? newest?.id))

  sourceYearId.value = active?.id ?? newest?.id ?? ''
  targetYearId.value = other?.id ?? ''
  sourceSectionId.value = props.sections[0]?.id ?? ''
  targetSectionId.value = props.sections[1]?.id ?? props.sections[0]?.id ?? ''
})

let rosterRequestSeq = 0
async function loadRoster() {
  if (!open.value || !sourceYearId.value || !sourceSectionId.value || !targetYearId.value) {
    roster.value = []
    selectedStudentIds.value = []
    return
  }
  const reqId = ++rosterRequestSeq
  loadingRoster.value = true
  problem.value = null
  try {
    const rows = await convexClient.query(api.academics.promotionRoster, {
      sourceYearId: sourceYearId.value as Id<'academicYears'>,
      sourceSectionId: sourceSectionId.value as Id<'classSections'>,
      targetYearId: targetYearId.value as Id<'academicYears'>,
    })
    if (reqId !== rosterRequestSeq) return
    roster.value = rows
    selectedStudentIds.value = rows
      .filter((row) => !row.alreadyInTarget)
      .map((row) => row.studentId)
  } catch (error) {
    if (reqId !== rosterRequestSeq) return
    const data = (error as { data?: { message?: string } })?.data
    problem.value = data?.message ?? 'Could not load class roster.'
    roster.value = []
    selectedStudentIds.value = []
  } finally {
    if (reqId === rosterRequestSeq) loadingRoster.value = false
  }
}

watch([open, sourceYearId, sourceSectionId, targetYearId], () => {
  summary.value = null
  if (open.value) void loadRoster()
})

const eligibleCount = computed(() => roster.value.filter((row) => !row.alreadyInTarget).length)

function selectAllEligible(checked: boolean) {
  selectedStudentIds.value = checked
    ? roster.value.filter((row) => !row.alreadyInTarget).map((row) => row.studentId)
    : []
}

async function submit() {
  if (isPending.value || selectedStudentIds.value.length === 0) return
  problem.value = null
  summary.value = null
  try {
    const result = await promoteStudents({
      sourceYearId: sourceYearId.value as Id<'academicYears'>,
      targetYearId: targetYearId.value as Id<'academicYears'>,
      sourceSectionId: sourceSectionId.value as Id<'classSections'>,
      targetSectionId: targetSectionId.value as Id<'classSections'>,
      studentIds: selectedStudentIds.value as Id<'students'>[],
    })
    summary.value = result
    await loadRoster()
  } catch (error) {
    const data = (error as { data?: { message?: string } })?.data
    problem.value = data?.message ?? 'Could not promote students.'
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="Promote or roll over class" wide>
    <div class="flex flex-col gap-4">
      <p class="text-caption text-ink-secondary">
        Enrol students from a previous or current academic year into a class section in another year.
        Uncheck any student repeating their current class.
      </p>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AppSelect
          v-model="sourceYearId"
          label="From academic year"
          placeholder="Choose source year"
          :options="yearOptions"
        />
        <AppSelect
          v-model="targetYearId"
          label="To academic year"
          placeholder="Choose target year"
          :options="yearOptions"
        />
        <AppSelect
          v-model="sourceSectionId"
          label="From class"
          placeholder="Choose source class"
          :options="sectionOptions"
        />
        <AppSelect
          v-model="targetSectionId"
          label="To class"
          placeholder="Choose target class"
          :options="sectionOptions"
        />
      </div>

      <p
        v-if="sourceYearId && targetYearId && sourceYearId === targetYearId"
        class="rounded-sm bg-caution-bg px-3 py-2 text-caption text-caution-text"
      >
        Choose a different target academic year to promote or roll over students.
      </p>

      <div v-if="loadingRoster" class="h-32 animate-pulse rounded-sm bg-page" aria-busy="true" />

      <div v-else-if="roster.length > 0" class="rounded-sm border border-hairline">
        <div class="flex items-center justify-between border-b border-hairline bg-page px-3 py-2">
          <span class="text-badge font-semibold uppercase tracking-wide text-ink-secondary">
            Students ({{ selectedStudentIds.length }} of {{ eligibleCount }} eligible selected)
          </span>
          <div class="flex items-center gap-3 text-caption">
            <button
              type="button"
              class="font-medium text-brass hover:underline"
              @click="selectAllEligible(true)"
            >
              Select all
            </button>
            <button
              type="button"
              class="font-medium text-ink-secondary hover:underline"
              @click="selectAllEligible(false)"
            >
              Clear
            </button>
          </div>
        </div>

        <div class="max-h-52 divide-y divide-hairline overflow-y-auto">
          <label
            v-for="student in roster"
            :key="student.studentId"
            class="flex items-center justify-between gap-2 px-3 py-2 text-body"
            :class="student.alreadyInTarget ? 'bg-page/60 text-ink-disabled' : 'cursor-pointer hover:bg-page'"
          >
            <span class="flex items-center gap-2.5">
              <input
                v-model="selectedStudentIds"
                :value="student.studentId"
                type="checkbox"
                :disabled="student.alreadyInTarget"
                class="h-4 w-4 rounded border-hairline accent-brass"
              >
              <span>{{ student.fullName }}</span>
            </span>
            <span v-if="student.alreadyInTarget" class="text-caption text-ink-secondary">
              Already enrolled in target year
            </span>
          </label>
        </div>
      </div>

      <p
        v-else-if="!problem && sourceYearId && sourceSectionId && targetYearId"
        class="rounded-sm bg-page px-3.5 py-2.5 text-caption text-ink-secondary"
      >
        No students enrolled in that source class for the selected academic year.
      </p>

      <p v-if="problem" class="rounded-sm bg-negative-bg px-3 py-2 text-caption text-negative-text">
        {{ problem }}
      </p>

      <p
        v-if="summary"
        class="rounded-sm bg-positive-bg px-3.5 py-2.5 text-caption text-positive-text"
      >
        Promoted <strong>{{ summary.promoted }}</strong> student(s)
        <template v-if="summary.skipped > 0">
          (skipped {{ summary.skipped }} already enrolled)
        </template>.
      </p>
    </div>

    <template #footer>
      <AppButton variant="secondary" @click="open = false">Close</AppButton>
      <AppButton
        :disabled="
          isPending ||
          !sourceYearId ||
          !targetYearId ||
          sourceYearId === targetYearId ||
          !sourceSectionId ||
          !targetSectionId ||
          selectedStudentIds.length === 0
        "
        @click="submit"
      >
        {{ isPending ? 'Promoting…' : `Promote ${selectedStudentIds.length} student(s)` }}
      </AppButton>
    </template>
  </AppModal>
</template>
