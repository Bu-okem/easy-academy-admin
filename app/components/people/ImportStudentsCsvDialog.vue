<script setup lang="ts">
import { api } from '~~/convex/_generated/api'

const open = defineModel<boolean>('open', { required: true })

const { mutate: importStudents, isPending } = useConvexMutation(api.people.importStudentsCsv)

const rawCsv = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const problem = ref<string | null>(null)
const summary = ref<{ inserted: number; skipped: number; errors: string[] } | null>(null)

watch(open, (isOpen) => {
  if (isOpen) {
    rawCsv.value = ''
    if (fileInput.value) fileInput.value.value = ''
    problem.value = null
    summary.value = null
  }
})

interface ParsedRow {
  fullName: string
  email: string
  dateOfBirth: string
  classSection: string
}

const parsedRows = computed<ParsedRow[]>(() => {
  if (!rawCsv.value.trim()) return []
  const grid = parseCsv(rawCsv.value)
  if (grid.length === 0) return []

  const first = grid[0]!.map((cell) => cell.toLowerCase())
  const hasHeader =
    first.some((cell) => cell.includes('name')) && first.some((cell) => cell.includes('email'))

  const dataRows = hasHeader ? grid.slice(1) : grid
  return dataRows.map((cols) => ({
    fullName: cols[0] ?? '',
    email: cols[1] ?? '',
    dateOfBirth: cols[2] ?? '',
    classSection: cols[3] ?? '',
  }))
})

function downloadTemplate() {
  const sample = toCsv(
    ['Full Name', 'Email', 'Date of Birth (YYYY-MM-DD)', 'Class Section'],
    [
      ['Adaeze Okonkwo', 'adaeze.okonkwo@crestviewacademy.edu.ng', '2014-05-12', 'JSS 1A'],
      ['Tunde Adebayo', 'tunde.adebayo@crestviewacademy.edu.ng', '2013-11-03', 'JSS 2B'],
    ]
  )
  downloadCsv('students-import-template.csv', sample)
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
  if (parsedRows.value.length === 0 || isPending.value) return
  problem.value = null
  summary.value = null
  try {
    summary.value = await importStudents({
      rows: parsedRows.value.map((row) => ({
        fullName: row.fullName,
        email: row.email,
        dateOfBirth: row.dateOfBirth,
        ...(row.classSection ? { classSection: row.classSection } : {}),
      })),
    })
    rawCsv.value = ''
  } catch (error) {
    const data = (error as { data?: { message?: string } })?.data
    problem.value = data?.message ?? 'Could not import students. Please check your CSV.'
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="Import students from CSV" wide>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-page p-3.5">
        <p class="text-caption text-ink-secondary">
          Columns: <strong class="font-semibold text-ink">Full Name, Email, Date of Birth (YYYY-MM-DD), Class Section</strong>.
          Existing emails are skipped automatically.
        </p>
        <button
          type="button"
          class="text-caption font-medium text-brass hover:underline"
          @click="downloadTemplate"
        >
          Download template CSV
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
          placeholder="Adaeze Okonkwo, adaeze@crestviewacademy.edu.ng, 2014-05-12, JSS 1A"
          class="w-full rounded-sm border border-hairline bg-surface p-3 font-mono text-caption text-ink focus:border-brass focus:outline-none"
        />
      </div>

      <div v-if="parsedRows.length > 0" class="rounded-sm border border-hairline">
        <p class="border-b border-hairline bg-page px-3 py-2 text-badge font-semibold uppercase tracking-wide text-ink-secondary">
          Preview ({{ parsedRows.length }} row{{ parsedRows.length === 1 ? '' : 's' }})
        </p>
        <div class="max-h-40 overflow-y-auto">
          <table class="w-full text-left text-caption">
            <thead class="border-b border-hairline bg-surface text-ink-secondary">
              <tr>
                <th class="px-3 py-1.5 font-medium">Name</th>
                <th class="px-3 py-1.5 font-medium">Email</th>
                <th class="px-3 py-1.5 font-medium">DOB</th>
                <th class="px-3 py-1.5 font-medium">Class</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-hairline">
              <tr v-for="(row, idx) in parsedRows.slice(0, 10)" :key="idx">
                <td class="px-3 py-1.5 text-ink">{{ row.fullName || '—' }}</td>
                <td class="px-3 py-1.5 text-ink-secondary">{{ row.email || '—' }}</td>
                <td class="px-3 py-1.5 text-ink-secondary">{{ row.dateOfBirth || '—' }}</td>
                <td class="px-3 py-1.5 text-ink-secondary">{{ row.classSection || 'Unassigned' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p
        v-if="problem"
        class="rounded-sm bg-negative-bg px-3 py-2 text-caption text-negative-text"
      >
        {{ problem }}
      </p>

      <div
        v-if="summary"
        class="rounded-sm bg-positive-bg px-3.5 py-2.5 text-caption text-positive-text"
      >
        Imported <strong>{{ summary.inserted }}</strong> student(s), skipped
        <strong>{{ summary.skipped }}</strong> existing email(s).
        <ul v-if="summary.errors.length > 0" class="mt-2 list-disc pl-4 text-negative-text">
          <li v-for="(errMsg, idx) in summary.errors" :key="idx">{{ errMsg }}</li>
        </ul>
      </div>
    </div>

    <template #footer>
      <AppButton variant="secondary" @click="open = false">Close</AppButton>
      <AppButton :disabled="isPending || parsedRows.length === 0" @click="submit">
        {{ isPending ? 'Importing…' : `Import ${parsedRows.length} row(s)` }}
      </AppButton>
    </template>
  </AppModal>
</template>
