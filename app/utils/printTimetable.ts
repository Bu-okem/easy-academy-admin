export interface PrintableTimetablePeriod {
  id: string
  name: string
  startTime: string
  endTime: string
  isBreak: boolean
}

export interface PrintableTimetableSlot {
  dayOfWeek: string
  periodId: string
  primary: string
  secondary: string
  tertiary: string
}

export interface PrintableTimetableData {
  schoolName?: string
  title: string
  termName: string
  days: readonly string[]
  periods: readonly PrintableTimetablePeriod[]
  slots: readonly PrintableTimetableSlot[]
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Opens an A4 landscape print window for a weekly timetable (class or personal teacher schedule).
 */
export function printTimetable(data: PrintableTimetableData): void {
  if (typeof window === 'undefined') return

  const schoolName = data.schoolName ?? 'Crestview Secondary School'
  const slotMap = new Map(data.slots.map((s) => [`${s.dayOfWeek}::${s.periodId}`, s]))

  const headerCells = data.periods
    .map(
      (p) =>
        `<th class="${p.isBreak ? 'break-col' : ''}">
          <div>${escapeHtml(p.name)}</div>
          <div class="time">${escapeHtml(p.startTime)}–${escapeHtml(p.endTime)}</div>
        </th>`
    )
    .join('')

  const bodyRows = data.days
    .map((day, dayIndex) => {
      const cells = data.periods
        .map((period) => {
          if (period.isBreak) {
            if (dayIndex !== 0) return ''
            return `<td rowspan="${data.days.length}" class="break-cell"><span class="break-text">${escapeHtml(period.name)}</span></td>`
          }
          const slot = slotMap.get(`${day}::${period.id}`)
          if (!slot) return `<td class="empty">—</td>`
          return `<td>
            <div class="primary">${escapeHtml(slot.primary)}</div>
            <div class="secondary">${escapeHtml(slot.secondary)}</div>
            <div class="tertiary">${escapeHtml(slot.tertiary)}</div>
          </td>`
        })
        .join('')
      return `<tr><th scope="row" class="day-cell">${escapeHtml(day)}</th>${cells}</tr>`
    })
    .join('')

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Timetable — ${escapeHtml(data.title)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #1c1917;
      margin: 0;
      font-size: 11px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid #1c1917;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .school { font-size: 18px; font-weight: 700; margin: 0; }
    .sub { color: #57534e; margin: 2px 0 0; font-size: 12px; }
    .meta { text-align: right; font-size: 12px; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #d6d3d1; padding: 6px 7px; vertical-align: top; }
    thead th { background: #f5f5f4; text-align: left; font-size: 10px; }
    .time { font-weight: 400; color: #57534e; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .day-cell { width: 88px; background: #fafaf9; font-weight: 700; text-align: left; vertical-align: middle; }
    .break-col { width: 46px; text-align: center; background: #fafaf9; }
    .break-cell { background: #fafaf9; text-align: center; vertical-align: middle; color: #57534e; font-weight: 600; }
    .break-text { writing-mode: vertical-rl; transform: rotate(180deg); display: inline-block; letter-spacing: 0.05em; }
    .primary { font-weight: 700; color: #1c1917; }
    .secondary { color: #44403c; margin-top: 2px; font-size: 10px; }
    .tertiary { color: #78716c; font-size: 10px; }
    .empty { color: #a8a29e; text-align: center; vertical-align: middle; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="school">${escapeHtml(schoolName)}</h1>
      <p class="sub">Weekly Timetable · ${escapeHtml(data.title)}</p>
    </div>
    <div class="meta">${escapeHtml(data.termName)}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="day-cell">Day</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
</body>
</html>`

  const win = window.open('', '_blank', 'width=1100,height=720')
  if (!win) return
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
  setTimeout(() => {
    win.print()
  }, 150)
}
