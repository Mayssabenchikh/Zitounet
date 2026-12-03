import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { getHarvestReport, getHarvestReports } from './api'
import { date, number } from './format'
import { buildHarvestReportLabels, downloadHarvestReportPdf } from './harvestReportPdf'
import { useToast } from './Toast'
import { AccountGate, Pager, QueryState, usePrivateQuery } from './workspace'
import { Icon } from './Visuals'

export function HarvestReportsPage() {
  return <AccountGate><HarvestReports /></AccountGate>
}

function HarvestReports() {
  const { t, i18n } = useTranslation(['farmer', 'workspace', 'auth', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const toast = useToast()
  const [page, setPage] = useState(1)
  const [busyId, setBusyId] = useState<number | null>(null)
  const list = usePrivateQuery(['harvest-reports', page], signal => getHarvestReports(page, signal))

  async function openPdf(reportId: number) {
    if (busyId != null) return
    setBusyId(reportId)
    try {
      const report = await getHarvestReport(reportId)
      const labels = buildHarvestReportLabels(language, (key, values) => t(`farmer:pdf.${key}`, values))
      await downloadHarvestReportPdf(report, language, labels)
      toast.success(t('farmer:pdfDownloaded'))
      // Refresh list so "Nouveau" becomes "Voir" after mark-as-read on GET.
      void list.refetch()
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('common:actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  return <main className="workspace-page harvest-reports-page">
    <header className="operations-toolbar">
      <div className="operations-toolbar-copy">
        <span className="operations-toolbar-icon" aria-hidden="true"><Icon name="oil" /></span>
        <div>
          <h1>{t('farmer:myReports')}</h1>
          <p className="dashboard-intro">{t('farmer:myReportsHelp')}</p>
        </div>
      </div>
    </header>

    <section className="operations-panel">
      <div className="operations-panel-body">
        <QueryState query={list}>
          {list.data?.results.length === 0
            ? <p className="empty-state">{t('farmer:noReports')}</p>
            : <div className="operations-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('workspace:bookingRef')}</th>
                      <th scope="col">{t('farmer:reportMill')}</th>
                      <th scope="col">{t('farmer:reportLitres')}</th>
                      <th scope="col">{t('farmer:reportPayment')}</th>
                      <th scope="col">{t('farmer:reportSent')}</th>
                      <th scope="col">{t('farmer:viewReport')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data?.results.map(report => (
                      <tr key={report.id} data-unread={report.lu_le ? undefined : 'true'}>
                        <td>
                          <Link className="operations-booking-link" to={`/reservations/${report.reservation_id}`}>
                            {t('auth:bookingNumber', { id: number(report.reservation_id, language) })}
                          </Link>
                        </td>
                        <td>{report.huilerie_nom}</td>
                        <td>{number(Number(report.litres_reels), language)} L</td>
                        <td>{number(Number(report.paiement_final_tnd), language)} TND</td>
                        <td>{date(report.envoye_le, language)}</td>
                        <td>
                          <button type="button" className="text-button"
                            disabled={busyId === report.id}
                            aria-busy={busyId === report.id}
                            onClick={() => void openPdf(report.id)}>
                            {busyId === report.id
                              ? t('common:loading')
                              : report.lu_le ? t('farmer:viewReport') : t('farmer:viewUnreadReport')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </QueryState>
      </div>
      <div className="operations-pagination">
        <p className="operations-pagination-count">
          {t('workspace:total', { amount: number(list.data?.count ?? 0, language) })}
        </p>
        <Pager data={list.data} page={page} setPage={setPage} busy={list.isFetching} always />
      </div>
    </section>
  </main>
}
