<script setup lang="ts">
import { api } from '~~/convex/_generated/api'

const { data, isPending, error } = useConvexQuery(api.overview.staffDashboard)

const kpis = computed(() => {
  if (!data.value) return []
  return [
    {
      label: 'Students',
      value: String(data.value.counts.students),
      caption: `${data.value.counts.families} registered guardians`,
      icon: 'users',
    },
    {
      label: 'Faculty & staff',
      value: String(data.value.counts.teachers + data.value.counts.staff),
      caption: `${data.value.counts.teachers} teachers · ${data.value.counts.staff} non-teaching`,
      icon: 'users',
    },
    {
      label: `Classes & rooms (${data.value.todayDay})`,
      value: `${data.value.counts.sections} / ${data.value.counts.classrooms}`,
      caption: `${data.value.todayLessonCount} scheduled lessons today`,
      icon: 'board',
    },
  ]
})
</script>

<template>
  <div>
    <PageHeader
      title="Staff Overview"
      :caption="
        data
          ? `${data.academicYear} · ${data.termName} (${data.termStartDate} to ${data.termEndDate})`
          : 'School directory, calendar, and daily schedule'
      "
    />

    <div v-if="isPending" class="grid grid-cols-12 gap-6" aria-busy="true">
      <div
        v-for="n in 3"
        :key="n"
        class="col-span-12 h-[132px] animate-pulse rounded-lg bg-surface shadow-card md:col-span-6 xl:col-span-4"
      />
    </div>

    <p
      v-else-if="error"
      class="rounded-lg bg-negative-bg px-6 py-4 text-body text-negative-text shadow-card"
    >
      {{ convexErrorMessage(error, 'The staff overview could not be loaded.') }}
    </p>

    <EmptyState
      v-else-if="!data"
      icon="calendar"
      message="No academic year or term is active yet."
    />

    <div v-else class="flex flex-col gap-6">
      <div class="grid grid-cols-12 gap-6">
        <KpiCard
          v-for="kpi in kpis"
          :key="kpi.label"
          v-bind="kpi"
          class="col-span-12 md:col-span-6 xl:col-span-4"
        />
      </div>

      <div class="grid grid-cols-12 gap-6">
        <!-- Daily bell schedule -->
        <section class="col-span-12 rounded-lg bg-surface p-6 shadow-card xl:col-span-7">
          <div class="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-section font-medium text-ink">Daily bell schedule</h2>
              <p class="mt-0.5 text-caption text-ink-secondary">
                {{ data.periods.length }} periods configured for the school day
              </p>
            </div>
            <NuxtLink
              to="/timetable"
              class="text-caption font-medium text-brass hover:underline"
            >
              View timetable
            </NuxtLink>
          </div>

          <p v-if="data.periods.length === 0" class="text-body text-ink-secondary">
            No bell schedule periods configured yet.
          </p>

          <ul v-else class="divide-y divide-hairline">
            <li
              v-for="period in data.periods"
              :key="period.id"
              class="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
            >
              <span
                class="text-body"
                :class="period.isBreak ? 'text-ink-secondary' : 'font-medium text-ink'"
              >
                {{ period.name }}
                <span v-if="period.isBreak" class="ml-1.5 text-caption">(Break)</span>
              </span>
              <span class="text-caption tabular-nums text-ink-secondary">
                {{ period.startTime }}–{{ period.endTime }}
              </span>
            </li>
          </ul>
        </section>

        <!-- Quick directory & records access -->
        <section class="col-span-12 rounded-lg bg-surface p-6 shadow-card xl:col-span-5">
          <h2 class="mb-4 font-display text-section font-medium text-ink">Quick links</h2>
          <div class="flex flex-col gap-2.5">
            <NuxtLink
              to="/people?tab=students"
              class="flex items-center justify-between rounded-sm border border-hairline px-4 py-3 text-body font-medium text-ink transition hover:bg-page"
            >
              <span>Student directory</span>
              <span class="text-caption text-ink-secondary">{{ data.counts.students }}</span>
            </NuxtLink>
            <NuxtLink
              to="/people?tab=teachers"
              class="flex items-center justify-between rounded-sm border border-hairline px-4 py-3 text-body font-medium text-ink transition hover:bg-page"
            >
              <span>Teachers &amp; staff</span>
              <span class="text-caption text-ink-secondary">
                {{ data.counts.teachers + data.counts.staff }}
              </span>
            </NuxtLink>
            <NuxtLink
              to="/results"
              class="flex items-center justify-between rounded-sm border border-hairline px-4 py-3 text-body font-medium text-ink transition hover:bg-page"
            >
              <span>Term results &amp; report cards</span>
              <span class="text-caption text-ink-secondary">Read-only</span>
            </NuxtLink>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
