<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'

type Day = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'
type ViewMode = 'class' | 'mine'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

const route = useRoute()
const router = useRouter()

const weekdayList: Day[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
// Per-class toggle so admins can reveal Saturday for one specific class before placing its first Saturday lesson.
const saturdayOverrides = ref<Record<string, boolean>>({})

const selectedSection = ref<string>(
  typeof route.query.section === 'string' ? route.query.section : ''
)
const focusedSlotId = computed(() =>
  typeof route.query.slot === 'string' ? route.query.slot : null
)
const { can, role } = useViewer()

const viewMode = ref<ViewMode>('class')
watch(role, (nextRole) => {
  if (nextRole !== 'teacher') viewMode.value = 'class'
})

// Live clock for highlighting today's row and the currently active period (client-only after mount to avoid SSR hydration mismatches).
const hasMounted = ref(false)
const now = ref(new Date())
let clockTimer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  hasMounted.value = true
  now.value = new Date()
  clockTimer = setInterval(() => {
    now.value = new Date()
  }, 60_000)
})
onBeforeUnmount(() => {
  if (clockTimer) clearInterval(clockTimer)
})

const todayDay = computed(() => (hasMounted.value ? (DAY_NAMES[now.value.getDay()] ?? '') : ''))
const currentClock = computed(() => {
  const h = String(now.value.getHours()).padStart(2, '0')
  const m = String(now.value.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
})

const isTodayActiveOnTimetable = computed(() => {
  if (!hasMounted.value) return false
  if (todayDay.value === 'Sunday') return false
  if (todayDay.value === 'Saturday') {
    return viewMode.value === 'mine' ? myHasSaturdaySlots.value : classHasSaturdaySlots.value
  }
  return true
})

const isCurrentPeriod = (period: { startTime: string; endTime: string }) =>
  isTodayActiveOnTimetable.value &&
  period.startTime <= currentClock.value &&
  currentClock.value < period.endTime

const { data: sections } = useConvexQuery(api.timetable.sections)
const { data: grid, isPending, error: gridError } = useConvexQuery(
  api.timetable.grid,
  computed(() => ({
    classSectionId:
      selectedSection.value === ''
        ? undefined
        : (selectedSection.value as Id<'classSections'>),
  }))
)
const { data: myGrid, isPending: myGridPending, error: myGridError } = useConvexQuery(api.timetable.myGrid)

const sectionOptions = computed(() =>
  (sections.value ?? []).map((section) => ({ value: section.id, label: section.name }))
)

// The query falls back to the first section; reflect that back into the picker
// so the control never disagrees with the grid beneath it.
watch(grid, (value) => {
  if (value && selectedSection.value === '') selectedSection.value = value.section.id
})

watch(selectedSection, (value) => {
  if (!value || route.query.section === value) return
  router.replace({ query: { section: value } })
})

watch(
  () => route.query.section,
  (section) => {
    if (typeof section === 'string' && section !== selectedSection.value) {
      selectedSection.value = section
      viewMode.value = 'class'
    }
  }
)

const currentSectionId = computed(() => grid.value?.section.id ?? selectedSection.value)
const classHasSaturdaySlots = computed(
  () => grid.value?.slots.some((slot) => slot.dayOfWeek === 'Saturday') ?? false
)
const myHasSaturdaySlots = computed(
  () => myGrid.value?.slots.some((slot) => slot.dayOfWeek === 'Saturday') ?? false
)

const includeSaturdayForClass = computed<boolean>({
  get() {
    if (classHasSaturdaySlots.value) return true
    return Boolean(currentSectionId.value && saturdayOverrides.value[currentSectionId.value])
  },
  set(next) {
    if (!currentSectionId.value) return
    saturdayOverrides.value = {
      ...saturdayOverrides.value,
      [currentSectionId.value]: next,
    }
  },
})

const showSaturday = computed(() =>
  viewMode.value === 'mine' ? myHasSaturdaySlots.value : includeSaturdayForClass.value
)

const days = computed<Day[]>(() =>
  showSaturday.value ? [...weekdayList, 'Saturday'] : weekdayList
)

/** What sits in one cell of the class grid, if anything. */
const slotAt = (day: Day, periodId: string) =>
  grid.value?.slots.find((slot) => slot.dayOfWeek === day && slot.periodId === periodId) ?? null

/** What sits in one cell of the teacher's personal schedule, if anything. */
const mySlotAt = (day: Day, periodId: string) =>
  myGrid.value?.slots.find((slot) => slot.dayOfWeek === day && slot.periodId === periodId) ?? null

function handlePrint() {
  if (viewMode.value === 'mine' && myGrid.value) {
    printTimetable({
      title: `${myGrid.value.teacherName} (Personal Schedule)`,
      termName: myGrid.value.term.name,
      days: days.value,
      periods: myGrid.value.periods,
      slots: myGrid.value.slots.map((slot) => ({
        dayOfWeek: slot.dayOfWeek,
        periodId: slot.periodId,
        primary: slot.subject,
        secondary: slot.sectionName,
        tertiary: slot.classroom,
      })),
    })
    return
  }

  if (!grid.value) return
  printTimetable({
    title: grid.value.section.name,
    termName: grid.value.term.name,
    days: days.value,
    periods: grid.value.periods,
    slots: grid.value.slots.map((slot) => ({
      dayOfWeek: slot.dayOfWeek,
      periodId: slot.periodId,
      primary: slot.subject,
      secondary: slot.teacher,
      tertiary: slot.classroom,
    })),
  })
}

useHead({ title: 'Timetable' })

// --- Placing and removing ---------------------------------------------------
const bellScheduleDialog = ref(false)
const dialogOpen = ref(false)
const target = ref<{ day: Day; periodId: string; periodName: string } | null>(null)
const occupied = ref<ReturnType<typeof slotAt>>(null)

function openCell(day: Day, period: { id: string; name: string; isBreak: boolean }) {
  if (period.isBreak || !can('timetable.manage')) return
  target.value = { day, periodId: period.id, periodName: period.name }
  occupied.value = slotAt(day, period.id)
  dialogOpen.value = true
}

const activeError = computed(() =>
  viewMode.value === 'mine' ? myGridError.value : gridError.value
)
const activeLoading = computed(() =>
  viewMode.value === 'mine' ? myGridPending.value : isPending.value
)
const activePeriods = computed(() =>
  viewMode.value === 'mine' ? (myGrid.value?.periods ?? []) : (grid.value?.periods ?? [])
)
const hasActiveGrid = computed(() =>
  viewMode.value === 'mine' ? Boolean(myGrid.value) : Boolean(grid.value)
)
</script>

<template>
  <div>
    <PageHeader
      title="Timetable"
      :caption="
        viewMode === 'mine' && myGrid
          ? `${myGrid.teacherName} · Personal weekly schedule · ${myGrid.term.name}`
          : grid
            ? `${grid.section.name} · ${grid.term.name}`
            : 'The master schedule for the active term'
      "
    />

    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div class="flex flex-wrap items-end gap-4">
        <div
          v-if="role === 'teacher'"
          role="tablist"
          aria-label="Timetable view"
          class="inline-flex rounded-sm border border-hairline bg-surface p-1"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="viewMode === 'class'"
            class="rounded-sm px-3 py-1.5 text-caption font-semibold transition"
            :class="
              viewMode === 'class' ? 'bg-page text-ink' : 'text-ink-secondary hover:text-ink'
            "
            @click="viewMode = 'class'"
          >
            Class timetable
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="viewMode === 'mine'"
            class="rounded-sm px-3 py-1.5 text-caption font-semibold transition"
            :class="
              viewMode === 'mine' ? 'bg-page text-ink' : 'text-ink-secondary hover:text-ink'
            "
            @click="viewMode = 'mine'"
          >
            My weekly schedule
          </button>
        </div>

        <div v-if="viewMode === 'class'" class="w-56">
          <AppSelect
            v-model="selectedSection"
            label="Class section"
            placeholder="Choose a class"
            :options="sectionOptions"
          />
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <label
          v-if="viewMode === 'class' && can('timetable.manage') && grid"
          class="flex items-center gap-2 text-body text-ink"
          :title="
            classHasSaturdaySlots
              ? 'Remove all Saturday lessons for this class to hide Saturday.'
              : `Show Saturday row for ${grid.section.name}`
          "
        >
          <input
            v-model="includeSaturdayForClass"
            type="checkbox"
            :disabled="classHasSaturdaySlots"
            class="h-4 w-4 rounded border-hairline accent-brass disabled:cursor-not-allowed disabled:opacity-60"
          >
          <span>Include Saturday ({{ grid.section.name }})</span>
        </label>

        <AppButton variant="secondary" :disabled="!hasActiveGrid" @click="handlePrint">
          Print / Save PDF
        </AppButton>

        <button
          v-if="can('academics.manage')"
          type="button"
          class="rounded-sm border border-hairline bg-surface px-3.5 py-2 text-caption font-medium text-ink transition hover:bg-page"
          @click="bellScheduleDialog = true"
        >
          Customize bell schedule
        </button>
      </div>
    </div>

    <div
      v-if="activeLoading"
      class="h-64 animate-pulse rounded-lg bg-surface shadow-card"
      aria-busy="true"
    />

    <p
      v-else-if="activeError"
      class="rounded-lg bg-negative-bg px-6 py-4 text-body text-negative-text shadow-card"
    >
      {{ convexErrorMessage(activeError, 'The timetable could not be loaded.') }}
    </p>

    <EmptyState
      v-else-if="!hasActiveGrid"
      icon="calendar"
      message="No academic year is active yet. Create one and mark it active to build a timetable."
    />

    <div v-else class="overflow-x-auto rounded-lg bg-surface shadow-card">
      <table class="w-full border-collapse text-body">
        <caption class="sr-only">
          {{
            viewMode === 'mine' && myGrid
              ? `${myGrid.teacherName} personal weekly timetable`
              : `${grid?.section.name} timetable for ${grid?.term.name}`
          }}
        </caption>

        <thead>
          <tr class="border-b border-hairline">
            <th scope="col" class="w-32 px-4 py-3 text-left text-caption font-semibold text-ink-secondary">
              Day
            </th>
            <th
              v-for="period in activePeriods"
              :key="period.id"
              scope="col"
              class="px-3 py-3 text-left text-caption font-semibold text-ink-secondary"
              :class="[
                period.isBreak ? 'w-20 bg-page text-center' : 'min-w-[140px]',
                isCurrentPeriod(period) ? 'bg-brass-tint/50' : '',
              ]"
            >
              <span class="flex items-center gap-1.5 text-ink" :class="period.isBreak ? 'justify-center' : ''">
                <span>{{ period.name }}</span>
                <span
                  v-if="isCurrentPeriod(period)"
                  class="rounded-full bg-brass px-1.5 py-0.5 text-[10px] font-semibold text-white"
                >
                  Now
                </span>
              </span>
              <span class="block font-normal tabular-nums text-ink-secondary">
                {{ period.startTime }}–{{ period.endTime }}
              </span>
            </th>
          </tr>
        </thead>

        <tbody>
          <tr
            v-for="(day, dayIndex) in days"
            :key="day"
            class="border-b border-hairline last:border-b-0"
            :class="day === todayDay ? 'bg-brass-tint/20' : ''"
          >
            <th scope="row" class="px-4 py-3 text-left align-middle font-medium text-ink">
              <span class="flex items-center gap-1.5">
                <span>{{ day }}</span>
                <span
                  v-if="day === todayDay"
                  class="rounded-full bg-brass-tint px-1.5 py-0.5 text-[10px] font-semibold text-brass-dark"
                >
                  Today
                </span>
              </span>
            </th>

            <template v-for="period in activePeriods" :key="period.id">
              <!-- A break is one vertical band across the week, not placeable cells. -->
              <td
                v-if="period.isBreak && dayIndex === 0"
                :rowspan="days.length"
                class="border-x border-hairline bg-page px-2 py-3 text-center align-middle text-caption font-medium text-ink-secondary"
              >
                <span class="inline-block [writing-mode:vertical-rl] rotate-180 tracking-wide">
                  {{ period.name }}
                </span>
              </td>

              <!-- Personal weekly schedule cell (teacher mode) -->
              <td v-else-if="!period.isBreak && viewMode === 'mine'" class="p-1 align-top">
                <div
                  class="flex h-full min-h-[68px] w-full flex-col justify-center rounded-sm px-2.5 py-2 text-left"
                  :class="
                    mySlotAt(day, period.id)
                      ? 'border-l-4 border-brass bg-brass-tint'
                      : 'bg-page/40 text-ink-disabled'
                  "
                >
                  <template v-if="mySlotAt(day, period.id)">
                    <span class="text-body font-medium text-ink">
                      {{ mySlotAt(day, period.id)!.subject }}
                    </span>
                    <span class="text-caption font-medium text-brass-dark">
                      {{ mySlotAt(day, period.id)!.sectionName }}
                    </span>
                    <span class="text-caption text-ink-secondary">
                      {{ mySlotAt(day, period.id)!.classroom }}
                    </span>
                  </template>
                  <span v-else class="text-caption">Free</span>
                </div>
              </td>

              <!-- Class timetable cell -->
              <td v-else-if="!period.isBreak" class="p-1 align-top">
                <button
                  type="button"
                  :disabled="!can('timetable.manage')"
                  class="flex h-full min-h-[68px] w-full flex-col justify-center rounded-sm px-2.5 py-2 text-left transition-colors disabled:cursor-default"
                  :class="
                    slotAt(day, period.id)
                      ? [
                          focusedSlotId && slotAt(day, period.id)!.id === focusedSlotId
                            ? 'ring-2 ring-brass ring-offset-1'
                            : '',
                          role === 'teacher'
                            ? slotAt(day, period.id)!.isMine
                              ? 'border-l-4 border-brass bg-brass-tint'
                              : 'bg-page/70 opacity-70'
                            : can('timetable.manage')
                              ? 'bg-brass-tint/60 hover:bg-brass-tint'
                              : 'bg-brass-tint/60',
                        ]
                      : can('timetable.manage')
                        ? 'text-ink-disabled hover:bg-page'
                        : 'text-ink-disabled'
                  "
                  @click="openCell(day, period)"
                >
                  <template v-if="slotAt(day, period.id)">
                    <span class="flex items-center justify-between gap-1.5 text-body font-medium text-ink">
                      <span>{{ slotAt(day, period.id)!.subject }}</span>
                      <span
                        v-if="role === 'teacher' && slotAt(day, period.id)!.isMine"
                        class="shrink-0 rounded-full bg-brass px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      >
                        Yours
                      </span>
                    </span>
                    <span class="text-caption text-ink-secondary">
                      {{ slotAt(day, period.id)!.teacher }}
                    </span>
                    <span class="text-caption text-ink-secondary">
                      {{ slotAt(day, period.id)!.classroom }}
                    </span>
                  </template>
                  <span v-else-if="can('timetable.manage')" class="text-caption">+</span>
                </button>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>

    <TimetablePlaceLessonDialog
      v-if="can('timetable.manage')"
      v-model:open="dialogOpen"
      :target="target"
      :occupied="occupied"
      :class-section-id="grid?.section.id ?? null"
    />

    <AcademicsBellScheduleDialog
      v-if="can('academics.manage')"
      v-model:open="bellScheduleDialog"
    />
  </div>
</template>
