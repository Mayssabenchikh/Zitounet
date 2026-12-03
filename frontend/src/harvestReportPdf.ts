import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'
import type { HarvestReport } from './types'
import { date, number } from './format'

type Labels = {
  title: string
  subtitle: string
  booking: string
  mill: string
  variety: string
  slot: string
  quantityEstimated: string
  quantityActual: string
  litresEstimated: string
  litresActual: string
  paymentEstimated: string
  paymentFinal: string
  acidity: string
  comment: string
  sentAt: string
  footer: string
  details: string
  aiTitle: string
  aiHint: string
}

export function buildHarvestReportLabels(
  language: string,
  t: (key: string, values?: Record<string, string>) => string,
): Labels {
  const fr = language.startsWith('fr')
  const ar = language.startsWith('ar')
  return {
    title: fr ? 'Rapport de récolte' : ar ? 'تقرير المحصول' : 'Harvest report',
    subtitle: fr
      ? 'Document établi après trituration'
      : ar ? 'وثيقة صادرة بعد العصر' : 'Issued after olive milling',
    booking: fr ? 'Réservation' : ar ? 'الحجز' : 'Booking',
    mill: fr ? 'Huilerie' : ar ? 'المعصرة' : 'Mill',
    variety: fr ? 'Variété d’olive' : ar ? 'صنف الزيتون' : 'Olive variety',
    slot: fr ? 'Créneau prévu' : ar ? 'الموعد المخطط' : 'Scheduled slot',
    quantityEstimated: fr ? 'Quantité estimée' : ar ? 'الكمية التقديرية' : 'Estimated quantity',
    quantityActual: fr ? 'Quantité réelle' : ar ? 'الكمية الفعلية' : 'Actual quantity',
    litresEstimated: fr ? 'Huile estimée' : ar ? 'الزيت التقديري' : 'Estimated oil',
    litresActual: fr ? 'Huile réelle' : ar ? 'الزيت الفعلي' : 'Actual oil',
    paymentEstimated: fr ? 'Paiement estimé' : ar ? 'الدفع التقديري' : 'Estimated payment',
    paymentFinal: fr ? 'Paiement final' : ar ? 'الدفع النهائي' : 'Final payment',
    acidity: fr ? 'Acidité' : ar ? 'الحموضة' : 'Acidity',
    comment: fr ? 'Commentaire' : ar ? 'ملاحظة' : 'Comment',
    sentAt: fr ? 'Envoyé le' : ar ? 'أُرسل في' : 'Sent on',
    details: fr ? 'Détails' : ar ? 'التفاصيل' : 'Details',
    aiTitle: fr ? 'Conseil IA — huile & qualité' : ar ? 'توصية الذكاء الاصطناعي — الزيت والجودة' : 'AI advice — oil & quality',
    aiHint: fr
      ? 'Repères indicatifs pour vous aider à conserver et utiliser votre huile.'
      : ar ? 'إرشادات تقريبية لمساعدتك على حفظ الزيت واستخدامه.'
        : 'Indicative guidance to help you store and use your oil.',
    footer: t('footer', { brand: 'ZitouNet' }),
  }
}

function fmt(value: string | number | null | undefined, language: string, suffix = '') {
  if (value == null || value === '') return '—'
  const amount = number(Number(value), language)
  return suffix ? `${amount}\u00a0${suffix}` : amount
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function reportMarkup(report: HarvestReport, language: string, labels: Labels) {
  const dir = language.startsWith('ar') ? 'rtl' : 'ltr'
  const rows: [string, string][] = [
    [labels.variety, report.type_olive_nom || '—'],
    [labels.slot, `${date(report.debut_prevu, language)} → ${date(report.fin_prevue, language)}`],
    [labels.quantityEstimated, fmt(report.quantite_estimee_kg, language, 'kg')],
    [labels.litresEstimated, fmt(report.litres_estimes, language, 'L')],
    [labels.paymentEstimated, fmt(report.paiement_estime_tnd, language, 'TND')],
  ]
  if (report.acidite_pct != null && report.acidite_pct !== '') {
    rows.push([labels.acidity, fmt(report.acidite_pct, language, '%')])
  }

  return {
    dir,
    html: `
<style>
  .zn-report {
    width: 794px; color: #25291F; background: #FFFEF8;
    font: 14px/1.5 "Segoe UI", Tahoma, "Noto Naskh Arabic", Arial, sans-serif;
    border: 1px solid #D5DEC0; border-radius: 18px; overflow: hidden;
  }
  .zn-report * { box-sizing: border-box; }
  .zn-hero {
    padding: 28px 32px; background: linear-gradient(135deg, #4d5f35, #3F4A24 55%, #243018);
    color: #fff;
  }
  .zn-brand { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -.02em; }
  .zn-hero h1 { margin: 8px 0 4px; font-size: 20px; font-weight: 750; }
  .zn-hero p { margin: 0; opacity: .85; font-size: 13px; }
  .zn-body { padding: 28px 32px 24px; display: grid; gap: 18px; }
  .zn-intro {
    display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 16px 18px;
    background: #EEF1E7; border: 1px solid #D5DEC0; border-radius: 14px;
  }
  .zn-intro .label {
    display: block; font-size: 11px; font-weight: 750; letter-spacing: .06em;
    text-transform: uppercase; color: #6E765F; margin-bottom: 4px;
  }
  .zn-intro strong { font-size: 16px; }
  .zn-meta { margin-top: 10px; grid-column: 1 / -1; color: #6E765F; font-size: 12px; }
  .zn-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .zn-metric {
    padding: 14px 16px; border-radius: 14px; border: 1px solid #D5DEC0; background: #fff;
  }
  .zn-metric.oil { background: #f4f7ea; border-color: #c9d4ae; }
  .zn-metric.pay { background: #faf5e8; border-color: #e2d3a8; }
  .zn-metric span {
    display: block; font-size: 11px; font-weight: 750; letter-spacing: .04em;
    text-transform: uppercase; color: #6E765F; margin-bottom: 6px;
  }
  .zn-metric strong { font-size: 22px; letter-spacing: -.02em; }
  .zn-report h2 {
    margin: 0; font-size: 14px; color: #3F4A24; letter-spacing: .04em; text-transform: uppercase;
  }
  .zn-details { display: grid; gap: 0; border: 1px solid #D5DEC0; border-radius: 14px; overflow: hidden; }
  .zn-row { display: grid; grid-template-columns: 0.9fr 1.1fr; gap: 12px; padding: 12px 16px; }
  .zn-row:nth-child(odd) { background: #fafaf6; }
  .zn-row .k { color: #6E765F; font-size: 12px; }
  .zn-row .v { font-weight: 700; }
  .zn-comment {
    padding: 14px 16px; border-radius: 14px; border: 1px solid #D5DEC0; background: #fff;
    white-space: pre-wrap;
  }
  .zn-ai {
    padding: 16px 18px; border-radius: 14px; border: 1px solid #c9d4ae;
    background: linear-gradient(165deg, #f4f7ea 0%, #fff 70%);
  }
  .zn-ai .badge {
    display: inline-block; margin: 0 0 8px; padding: 3px 8px; border-radius: 999px;
    background: #e7efd6; color: #3F4A24; font-size: 10px; font-weight: 800;
    letter-spacing: .06em; text-transform: uppercase;
  }
  .zn-ai h2 { margin: 0 0 6px; }
  .zn-ai .hint { margin: 0 0 10px; color: #6E765F; font-size: 12px; }
  .zn-ai .advice { margin: 0; white-space: pre-wrap; font-size: 13.5px; line-height: 1.55; }
  .zn-footer {
    margin-top: 8px; padding-top: 14px; border-top: 1px solid #D5DEC0;
    display: flex; justify-content: space-between; gap: 12px; color: #6E765F; font-size: 11px;
  }
</style>
<article class="zn-report" dir="${dir}" lang="${escapeHtml(language)}">
  <header class="zn-hero">
    <p class="zn-brand">ZitouNet</p>
    <h1>${escapeHtml(labels.title)}</h1>
    <p>${escapeHtml(labels.subtitle)}</p>
  </header>
  <div class="zn-body">
    <section class="zn-intro">
      <div>
        <span class="label">${escapeHtml(labels.booking)}</span>
        <strong>n° ${report.reservation_id}</strong>
      </div>
      <div>
        <span class="label">${escapeHtml(labels.mill)}</span>
        <strong>${escapeHtml(report.huilerie_nom || '—')}</strong>
      </div>
      <p class="zn-meta">${escapeHtml(labels.sentAt)} ${escapeHtml(date(report.envoye_le, language))}</p>
    </section>
    <section class="zn-metrics">
      <div class="zn-metric">
        <span>${escapeHtml(labels.quantityActual)}</span>
        <strong>${escapeHtml(fmt(report.quantite_reelle_kg, language, 'kg'))}</strong>
      </div>
      <div class="zn-metric oil">
        <span>${escapeHtml(labels.litresActual)}</span>
        <strong>${escapeHtml(fmt(report.litres_reels, language, 'L'))}</strong>
      </div>
      <div class="zn-metric pay">
        <span>${escapeHtml(labels.paymentFinal)}</span>
        <strong>${escapeHtml(fmt(report.paiement_final_tnd, language, 'TND'))}</strong>
      </div>
    </section>
    <section>
      <h2>${escapeHtml(labels.details)}</h2>
      <div class="zn-details" style="margin-top:10px">
        ${rows.map(([label, value]) => `
          <div class="zn-row">
            <div class="k">${escapeHtml(label)}</div>
            <div class="v">${escapeHtml(value)}</div>
          </div>`).join('')}
      </div>
    </section>
    ${report.commentaire?.trim() ? `
    <section>
      <h2>${escapeHtml(labels.comment)}</h2>
      <div class="zn-comment" style="margin-top:10px">${escapeHtml(report.commentaire.trim())}</div>
    </section>` : ''}
    ${report.conseil_ia?.trim() ? `
    <section class="zn-ai">
      <span class="badge">AI</span>
      <h2>${escapeHtml(labels.aiTitle)}</h2>
      <p class="hint">${escapeHtml(labels.aiHint)}</p>
      <p class="advice">${escapeHtml(report.conseil_ia.trim())}</p>
    </section>` : ''}
    <footer class="zn-footer">
      <span>${escapeHtml(labels.footer)}</span>
      <span>#${report.id}</span>
    </footer>
  </div>
</article>`,
  }
}

export async function downloadHarvestReportPdf(report: HarvestReport, language: string, labels: Labels) {
  const filename = `rapport-recolte-${report.reservation_id}.pdf`
  const { html } = reportMarkup(report, language, labels)
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;pointer-events:none;'
  host.innerHTML = html
  document.body.appendChild(host)

  try {
    const target = host.querySelector('.zn-report')
    if (!(target instanceof HTMLElement)) throw new Error('report_render_failed')

    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })

    const canvas = await html2canvas(target, {
      scale: 2,
      backgroundColor: '#FFFEF8',
      useCORS: true,
      logging: false,
    })

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const margin = 8
    const usableWidth = pageWidth - margin * 2
    const usableHeight = pageHeight - margin * 2
    const pageCanvasHeight = Math.max(1, Math.floor((usableHeight * canvas.width) / usableWidth))

    let sourceY = 0
    while (sourceY < canvas.height) {
      const sliceHeight = Math.min(pageCanvasHeight, canvas.height - sourceY)
      const pageCanvas = document.createElement('canvas')
      pageCanvas.width = canvas.width
      pageCanvas.height = sliceHeight
      const context = pageCanvas.getContext('2d')
      if (!context) throw new Error('report_render_failed')
      context.fillStyle = '#FFFEF8'
      context.fillRect(0, 0, pageCanvas.width, pageCanvas.height)
      context.drawImage(canvas, 0, sourceY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight)

      const sliceMm = (sliceHeight * usableWidth) / canvas.width
      if (sourceY > 0) pdf.addPage()
      pdf.addImage(pageCanvas.toDataURL('image/png'), 'PNG', margin, margin, usableWidth, sliceMm)
      sourceY += sliceHeight
    }

    pdf.save(filename)
    return filename
  } finally {
    host.remove()
  }
}
