export interface PrintableReportCardSubject {
  subjectName: string
  subjectCode?: string
  teacherName?: string
  cumulativeScore: number
  letterGrade: string
  teacherRemark?: string | null
}

export interface PrintableReportCardData {
  schoolName?: string
  studentName: string
  classSection?: string | null
  academicYear?: string | null
  termName: string
  termGpa?: number | null
  isPublished?: boolean
  presentDays?: number | null
  absentDays?: number | null
  subjects: PrintableReportCardSubject[]
  formTeacherRemark?: string | null
  principalRemark?: string | null
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function renderReportCardBody(data: PrintableReportCardData, schoolName: string): string {
  const avgScore =
    data.subjects.length > 0
      ? (
          data.subjects.reduce((sum, item) => sum + item.cumulativeScore, 0) / data.subjects.length
        ).toFixed(1)
      : '—'

  const rowsHtml =
    data.subjects.length > 0
      ? data.subjects
          .map(
            (subject) => `
          <tr>
            <td>
              <strong>${escapeHtml(subject.subjectName)}</strong>
              ${subject.subjectCode ? `<span class="muted"> (${escapeHtml(subject.subjectCode)})</span>` : ''}
            </td>
            <td class="num">${subject.cumulativeScore}%</td>
            <td class="center"><span class="grade">${escapeHtml(subject.letterGrade)}</span></td>
            <td>${escapeHtml(subject.teacherRemark ?? '—')}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" class="muted center">No subject results calculated yet.</td></tr>`

  const attendanceSummary =
    data.presentDays != null || data.absentDays != null
      ? `${data.presentDays ?? 0} present · ${data.absentDays ?? 0} absent`
      : '—'

  return `
  <section class="report-page">
    <div class="header">
      <div>
        <h1 class="school">${escapeHtml(schoolName)}</h1>
        <p class="subtitle">Student Terminal Report Card</p>
      </div>
      <div class="doc-title">
        <h2>${escapeHtml(data.termName)}</h2>
        <div class="badge">${escapeHtml(data.academicYear ?? 'Current Session')} · ${data.isPublished === false ? 'Draft' : 'Official'}</div>
      </div>
    </div>

    <div class="meta">
      <div>
        <div class="meta-label">Student</div>
        <div class="meta-value">${escapeHtml(data.studentName)}</div>
      </div>
      <div>
        <div class="meta-label">Class</div>
        <div class="meta-value">${escapeHtml(data.classSection ?? '—')}</div>
      </div>
      <div>
        <div class="meta-label">Average / GPA</div>
        <div class="meta-value">${avgScore}% · ${data.termGpa != null ? data.termGpa.toFixed(2) : '—'}</div>
      </div>
      <div>
        <div class="meta-label">Attendance</div>
        <div class="meta-value">${escapeHtml(attendanceSummary)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width: 34%;">Subject</th>
          <th class="num" style="width: 14%;">Score</th>
          <th class="center" style="width: 12%;">Grade</th>
          <th>Teacher Remark</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="remarks">
      <div class="remark-box">
        <h3>Form Teacher's Remark</h3>
        <p>${escapeHtml(data.formTeacherRemark?.trim() || '—')}</p>
      </div>
      <div class="remark-box">
        <h3>Principal's Remark</h3>
        <p>${escapeHtml(data.principalRemark?.trim() || '—')}</p>
      </div>
    </div>

    <div class="signatures">
      <div class="sig-line">Form Teacher Signature &amp; Date</div>
      <div class="sig-line">Principal Signature &amp; Stamp</div>
      <div class="sig-line">Parent / Guardian Signature</div>
    </div>

    <div class="footer">
      Generated on ${escapeHtml(new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}
    </div>
  </section>`
}

function openPrintDocument(title: string, bodyHtml: string): void {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #1c1917;
      margin: 0;
      padding: 0;
      font-size: 12px;
      line-height: 1.45;
    }
    .report-page { page-break-after: always; break-after: page; }
    .report-page:last-child { page-break-after: auto; break-after: auto; }
    @media screen {
      .report-page + .report-page {
        margin-top: 28px;
        padding-top: 28px;
        border-top: 2px dashed #d6d3d1;
      }
    }
    .header {
      border-bottom: 2px solid #1c1917;
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .school { font-size: 20px; font-weight: 700; letter-spacing: 0.02em; margin: 0; }
    .subtitle { font-size: 12px; color: #57534e; margin: 2px 0 0; }
    .doc-title { text-align: right; }
    .doc-title h2 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: 0.06em; }
    .badge {
      display: inline-block;
      margin-top: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 600;
      background: #f5f5f4;
      color: #44403c;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 16px;
      background: #fafaf9;
      border: 1px solid #e7e5e4;
      border-radius: 6px;
      padding: 10px 12px;
    }
    .meta-label { font-size: 10px; text-transform: uppercase; color: #78716c; font-weight: 600; }
    .meta-value { font-size: 13px; font-weight: 600; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { border: 1px solid #d6d3d1; padding: 7px 9px; text-align: left; }
    th { background: #f5f5f4; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #44403c; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .center { text-align: center; }
    .muted { color: #78716c; font-size: 11px; }
    .grade {
      display: inline-block;
      min-width: 24px;
      padding: 1px 6px;
      border-radius: 999px;
      background: #fef3c7;
      color: #92400e;
      font-weight: 700;
    }
    .remarks { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 28px; }
    .remark-box { border: 1px solid #d6d3d1; border-radius: 6px; padding: 10px 12px; min-height: 70px; }
    .remark-box h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; color: #57534e; }
    .remark-box p { margin: 0; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 32px; }
    .sig-line { border-top: 1px solid #44403c; padding-top: 6px; text-align: center; font-size: 11px; color: #57534e; }
    .footer { margin-top: 20px; font-size: 10px; color: #78716c; text-align: center; }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`

  const printWindow = window.open('', '_blank', 'width=900,height=700')
  if (!printWindow) return
  printWindow.document.open()
  printWindow.document.write(html)
  printWindow.document.close()
  printWindow.focus()
  setTimeout(() => {
    printWindow.print()
  }, 150)
}

/**
 * Opens a clean A4 print window styled for "Save as PDF" / physical printing
 * with Crestview Secondary School branding, subject breakdown, remarks, and signatures.
 */
export function printReportCard(data: PrintableReportCardData): void {
  if (typeof window === 'undefined') return
  const schoolName = data.schoolName ?? 'Crestview Secondary School'
  openPrintDocument(`Report Card — ${data.studentName}`, renderReportCardBody(data, schoolName))
}

/**
 * Opens one multi-page A4 print window containing every student's report card in a class,
 * formatted with one card per page for batch PDF saving or printing.
 */
export function printReportCards(
  cards: readonly PrintableReportCardData[],
  packTitle = 'Class Report Cards'
): void {
  if (typeof window === 'undefined' || cards.length === 0) return
  const bodyHtml = cards
    .map((card) => renderReportCardBody(card, card.schoolName ?? 'Crestview Secondary School'))
    .join('\n')
  openPrintDocument(packTitle, bodyHtml)
}
