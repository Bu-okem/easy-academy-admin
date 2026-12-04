<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'

const props = defineProps<{
  assessmentId: Id<'assessments'>
  assessmentLabel: string
  maxScore: number
  students: ReadonlyArray<{
    studentId: Id<'students'>
    fullName: string
    score: number | null
    status: 'present' | 'absent' | 'excused' | 'incomplete' | null
  }>
}>()

const open = defineModel<boolean>('open', { required: true })

const { mutate: recordBatch, isPending } = useConvexMutation(api.marks.recordBatch)

const rawCsv = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const problem = ref<string | null>(null)
const summary = ref<{ recorded: number; corrected: number } | null>(null)

watch(open, (isOpen) => {
  if (isOpen) {
    rawCsv.value = ''
    if (fileInput.value) fileInput.value.value = ''
    problem.value = null
    summary.value = null
  }
})

const parsed = computed(() =>
  parseMarksCsv(
    rawCsv.value,
    props.students.map((s) => ({ studentId: s.studentId, fullName: s.fullName })),
    props.maxScore
  )
)

function downloadTemplate() {
  const sample = toCsv(
    ['Student Name', 'Status', 'Score'],
    props.students.map((student) => [
      student.fullName,
      student.status ?? '',
      student.score ?? '',
    ])
  )
  const slug = props.assessmentLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  downloadCsv(`marks-template-${slug}.csv`, sample)
}

function handleFileUpload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    rawCsv.value = typeof reader.result === 'string' ? reader.result : ''
    problem.value = null
    summary.value = null
    input.value = ''
  }
  reader.readAsText(file)
}

async function submit() {
  if (isPending.value || parsed.value.validEntries.length === 0 || parsed.value.errorCount > 0) {
    return
  }
  problem.value = null
  summary.value = null
  try {
    summary.value = await recordBatch({
      assessmentId: props.assessmentId,
      entries: parsed.value.validEntries.map((entry) => ({
        studentId: entry.studentId as Id<'students'>,
        status: entry.status,
        score: entry.score,
      })),
    })
    rawCsv.value = ''
  } catch (error) {
    const data = (error as { data?: { message?: string } })?.data
    problem.value = data?.message ?? 'Could not import marks. Please check your CSV.'
  }
}
</script>

<template>
  <AppModal v-model:open="open" :title="`Import marks CSV · ${assessmentLabel}`" wide>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-page p-3.5">
        <p class="text-caption text-ink-secondary">
          Columns: <strong class="font-semibold text-ink">Student Name, Status, Score</strong>
          (or <strong class="font-semibold text-ink">Student Name, Score</strong>).
          Scores must be between 0 and {{ maxScore }}.
        </p>
        <button
          type="button"
          class="text-caption font-medium text-brass hover:underline"
          @click="downloadTemplate"
        >
          Download class template CSV
        </button>
      </div>

      <div>
        <label class="mb-1.5 block text-caption font-medium text-ink-secondary">
          Upload CSV file
        </label>
        <input
          ref="fileInput"
          type="file"
          accept=".csv,text/csv"
          class="block w-full text-caption text-ink-secondary file:mr-3 file:rounded-sm file:border file:border-hairline file:bg-surface file:px-3 file:py-1.5 file:text-caption file:font-medium file:text-ink hover:file:bg-page"
          @change="handleFileUpload"
        />
      </div>

      <div>
        <label class="mb-1.5 block text-caption font-medium text-ink-secondary">
          Or paste CSV rows
        </label>
        <textarea
          v-model="rawCsv"
          rows="5"
          placeholder="Adaeze Okonkwo, present, 84"
          class="w-full rounded-sm border border-hairline bg-surface p-3 font-mono text-caption text-ink focus:border-brass focus:outline-none"
        />
      </div>

      <div v-if="parsed.rows.length > 0" class="rounded-sm border border-hairline">
        <div class="flex items-center justify-between border-b border-hairline bg-page px-3 py-2">
          <span class="text-badge font-semibold uppercase tracking-wide text-ink-secondary">
            Preview ({{ parsed.validEntries.length }} ready · {{ parsed.errorCount }} issue{{ parsed.errorCount === 1 ? '' : 's' }})
          </span>
        </div>
        <div class="max-h-48 overflow-y-auto">
          <table class="w-full text-left text-caption">
            <thead class="border-b border-hairline bg-surface text-ink-secondary">
              <tr>
                <th class="px-3 py-1.5 font-medium">Row</th>
                <th class="px-3 py-1.5 font-medium">Student</th>
                <th class="px-3 py-1.5 font-medium">Status</th>
                <th class="px-3 py-1.5 font-medium">Score</th>
                <th class="px-3 py-1.5 font-medium">Check</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-hairline">
              <tr v-for="row in parsed.rows" :key="row.rowNumber">
                <td class="px-3 py-1.5 tabular-nums text-ink-secondary">{{ row.rowNumber }}</td>
                <td class="px-3 py-1.5 text-ink">{{ row.studentName || '—' }}</td>
                <td class="px-3 py-1.5 text-ink-secondary">{{ row.status ?? '—' }}</td>
                <td class="px-3 py-1.5 tabular-nums text-ink-secondary">
                  {{ row.score !== undefined ? row.score : '—' }}
                </td>
                <td class="px-3 py-1.5">
                  <span v-if="row.error" class="text-negative-text">{{ row.error }}</span>
                  <span v-else class="text-positive-text">Ready</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p v-if="problem" class="rounded-sm bg-negative-bg px-3 py-2 text-caption text-negative-text">
        {{ problem }}
      </p>

      <div
        v-if="summary"
        class="rounded-sm bg-positive-bg px-3.5 py-2.5 text-caption text-positive-text"
      >
        Saved marks: <strong>{{ summary.recorded }}</strong> recorded,
        <strong>{{ summary.corrected }}</strong> corrected.
      </div>
    </div>

    <template #footer>
      <AppButton variant="secondary" @click="open = false">Close</AppButton>
      <AppButton
        :disabled="isPending || parsed.validEntries.length === 0 || parsed.errorCount > 0"
        @click="submit"
      >
        {{ isPending ? 'Saving…' : `Save ${parsed.validEntries.length} mark(s)` }}
      </AppButton>
    </template>
  </AppModal>
</template>
