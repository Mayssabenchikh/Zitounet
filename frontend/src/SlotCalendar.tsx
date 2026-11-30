import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { date, number } from './format'
import { getSlotCalendar } from './workspaceApi'
import type { SlotSelection } from './types'

export default function SlotCalendar({ mill, slot, onChoose }: { mill: number; slot: SlotSelection;
  onChoose: (slot: SlotSelection) => void }) {
  const { t, i18n } = useTranslation('workspace')
  const [open, setOpen] = useState(false)
  const end = new Date(Date.parse(slot.start) + 86400000).toISOString()
  const query = useQuery({ queryKey: ['slots', mill, slot, i18n.resolvedLanguage], enabled: open,
    queryFn: ({ signal }) => getSlotCalendar(mill, slot.quantity, slot.start, end, signal) })
  return <section className="slot-calendar">
    <button type="button" className="location-button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('availableCalendar')}</button>
    {open && <><h4>{t('nextDaySlots')}</h4><p className="field-hint">{t('calendarHelp')}</p>
      {query.isPending && <p role="status">{t('common:loading')}</p>}
      {query.error && <div role="alert" className="error"><p>{query.error.message}</p>
        <button type="button" className="text-button" onClick={() => void query.refetch()}>{t('common:retry')}</button></div>}
      {!query.error && query.data && <>
        {query.data.creneaux.length === 0 && <p>{t('noSlots')}</p>}
        <ol className="calendar-slot-list">{query.data.creneaux.map(item => <li key={`${item.ligne_id}-${item.debut_prevu}`}>
          <strong>{item.nom_ligne}</strong><p>{date(item.debut_prevu, i18n.resolvedLanguage ?? 'fr')} → {date(item.fin_prevue, i18n.resolvedLanguage ?? 'fr')}</p>
          <p>{t('duration', { amount: number(item.duree_minutes, i18n.resolvedLanguage ?? 'fr') })}</p>
          <button type="button" className="text-button" onClick={() => onChoose({ quantity: slot.quantity, start: item.debut_prevu })}>{t('chooseSlot')}</button>
        </li>)}</ol>
        <p className="field-hint">{t('checked', { date: date(query.data.verifie_le, i18n.resolvedLanguage ?? 'fr') })}</p>
      </>}
    </>}
  </section>
}
