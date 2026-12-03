<script setup lang="ts">
import { api } from '~~/convex/_generated/api'

const { data, isPending, error } = useConvexQuery(api.overview.teacherDashboard)

const kpis = computed(() => {
  if (!data.value) return []
  return [
    {
      label: 'My students',
      value: String(data.value.taughtStudentCount),
      caption: 'Form & taught classes',
      icon: 'users',
    },
    {
      label: 'Classes taught',
      value: String(data.value.taughtClassCount),
      caption:
        data.value.subjects.length > 0
          ? data.value.subjects.slice(0, 2).join(', ')
          : 'No subjects assigned yet',
      icon: 'board',
    },
    {
      label: `Lessons today (${data.value.todayDay})`,
      value: String(data.value.todayLessons.length),
      caption: `${data.value.termName} · ${data.value.academicYear}`,
      icon: 'calendar',
    },
  ]
})
</script>

<template>
  <div>
    <PageHeader
      :title="data ? `Welcome, ${data.teacherName}` : 'Teacher Overview'"
      :caption="
        data
          ? `${data.academicYear} · ${data.termName} · ${data.todayDay}`
          : 'Your classes, form register, and daily schedule'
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
      {{ convexErrorMessage(error, 'Your teacher overview could not be loaded.') }}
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
        <!-- Today's teaching schedule -->
        <section class="col-span-12 rounded-lg bg-surface p-6 shadow-card xl:col-span-7">
          <div class="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-section font-medium text-ink">
                Today's lessons ({{ data.todayDay }})
              </h2>
              <p class="mt-0.5 text-caption text-ink-secondary">
                Your scheduled classes for today
              </p>
            </div>
            <NuxtLink
              to="/timetable"
              class="text-caption font-medium text-brass hover:underline"
            >
              Full timetable
            </NuxtLink>
          </div>

          <p v-if="data.todayLessons.length === 0" class="text-body text-ink-secondary">
            No lessons scheduled for you on {{ data.todayDay }}.
          </p>

          <ul v-else class="divide-y divide-hairline">
            <li
              v-for="lesson in data.todayLessons"
              :key="lesson.id"
              class="py-1 first:pt-0 last:pb-0"
            >
              <NuxtLink
                :to="`/timetable?section=${lesson.classSectionId}&slot=${lesson.id}`"
                class="flex flex-wrap items-center justify-between gap-3 rounded-sm px-2 py-2.5 transition hover:bg-page"
              >
                <div>
                  <p class="text-body font-medium text-ink">
                    {{ lesson.subjectName }} · {{ lesson.sectionName }}
                  </p>
                  <p class="text-caption text-ink-secondary">
                    {{ lesson.periodName }} ({{ lesson.startTime }}–{{ lesson.endTime }})
                  </p>
                </div>
                <span class="rounded-full bg-page px-3 py-1 text-caption font-medium text-ink">
                  {{ lesson.classroomName }}
                </span>
              </NuxtLink>
            </li>
          </ul>
        </section>

        <!-- Form class / attendance register status -->
        <section class="col-span-12 rounded-lg bg-surface p-6 shadow-card xl:col-span-5">
          <div class="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-section font-medium text-ink">Attendance registers</h2>
              <p class="mt-0.5 text-caption text-ink-secondary">
                Form classes &amp; substitute permissions
              </p>
            </div>
            <NuxtLink
              to="/operations"
              class="text-caption font-medium text-brass hover:underline"
            >
              Open operations
            </NuxtLink>
          </div>

          <p v-if="data.formClasses.length === 0" class="text-body text-ink-secondary">
            You are not assigned as a form teacher or substitute recorder this term.
          </p>

          <ul v-else class="divide-y divide-hairline">
            <li
              v-for="item in data.formClasses"
              :key="item.sectionId"
              class="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p class="text-body font-medium text-ink">{{ item.sectionName }}</p>
                <p class="text-caption text-ink-secondary">
                  <template v-if="!item.canTakeAttendanceToday">
                    No register scheduled for {{ data.todayDay }}
                  </template>
                  <template v-else>
                    {{ item.markedToday }} of {{ item.studentCount }} marked today
                  </template>
                </p>
              </div>
              <NuxtLink
                v-if="item.canTakeAttendanceToday"
                :to="`/operations?section=${item.sectionId}`"
                class="rounded-sm bg-brass px-3 py-1.5 text-caption font-medium text-white transition hover:bg-brass-dark"
              >
                {{ item.markedToday > 0 ? 'Update register' : 'Take register' }}
              </NuxtLink>
              <span
                v-else
                class="rounded-sm bg-page px-3 py-1.5 text-caption font-medium text-ink-secondary"
              >
                Closed today
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>
