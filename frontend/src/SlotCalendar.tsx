import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { date, number, timeOfDay } from './format'
import { getSlotCalendar } from './workspaceApi'
import { Icon } from './Visuals'
import type { SlotSelection } from './types'

export default function SlotCalendar({ mill, slot, onChoose }: { mill: number; slot: SlotSelection;
  onChoose: (slot: SlotSelection) => void }) {
  const { t, i18n } = useTranslation('workspace')
  const language = i18n.resolvedLanguage ?? 'fr'
  const [open, setOpen] = useState(false)
  const end = new Date(Date.parse(slot.start) + 86400000).toISOString()
  const query = useQuery({ queryKey: ['slots', mill, slot, language], enabled: open,
    queryFn: ({ signal }) => getSlotCalendar(mill, slot.quantity, slot.start, end, signal) })
  const slots = useMemo(() => {
    const list = Array.isArray(query.data?.creneaux) ? [...query.data.creneaux] : []
    return list.sort((a, b) => Date.parse(a.debut_prevu) - Date.parse(b.debut_prevu))
  }, [query.data?.creneaux])

  return (
    <section className="slot-calendar slot-calendar-compact">
      <button type="button" className="slot-calendar-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="calendar" />
        <span>{t('availableCalendar')}</span>
        <Icon name={open ? 'close' : 'arrow'} className={open ? '' : 'slot-calendar-caret'} />
      </button>
      {open && (
        <div className="slot-calendar-panel">
          <div className="slot-calendar-panel-head">
            <h4>{t('nextDaySlots')}</h4>
            <p className="field-hint">{t('calendarHelp')}</p>
          </div>
          {query.isPending && <p role="status">{t('common:loading')}</p>}
          {query.error && (
            <div role="alert" className="error">
              <p>{query.error.message}</p>
              <button type="button" className="text-button" onClick={() => void query.refetch()}>{t('common:retry')}</button>
            </div>
          )}
          {!query.error && query.data && (
            <>
              {slots.length === 0 && <p className="slot-calendar-empty">{t('noSlots')}</p>}
              {slots.length > 0 && (
                <div className="slot-chip-grid" role="list">
                  {slots.map(item => (
                    <article key={`${item.ligne_id}-${item.debut_prevu}`} className="slot-chip" role="listitem">
                      <div className="slot-chip-time">
                        <Icon name="clock" />
                        <strong>{timeOfDay(item.debut_prevu, language)} – {timeOfDay(item.fin_prevue, language)}</strong>
                      </div>
                      <p className="slot-chip-line">{item.nom_ligne}</p>
                      <p className="slot-chip-duration">{t('duration', { amount: number(item.duree_minutes, language) })}</p>
                      <button
                        type="button"
                        className="slot-chip-action"
                        onClick={() => onChoose({ quantity: slot.quantity, start: item.debut_prevu })}
                      >
                        {t('chooseSlot')}
                      </button>
                    </article>
                  ))}
                </div>
              )}
              <p className="field-hint slot-calendar-checked">{t('checked', { date: date(query.data.verifie_le, language) })}</p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
