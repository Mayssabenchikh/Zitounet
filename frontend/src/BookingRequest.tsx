import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, createBooking } from './api'
import { useAuth } from './Auth'
import { useToast } from './Toast'
import type { Booking } from './types'

export default function BookingRequest({ line, quantity, start, typeOliveId, onCreated, onFailed, returnTo }: {
  line: number; quantity: string; start: string; typeOliveId: number
  onCreated: (booking: Booking) => void
  onFailed: (message: string) => void
  returnTo: string
}) {
  const { t } = useTranslation(['auth', 'common'])
  const { user, pending, openLogin, refresh } = useAuth()
  const toast = useToast()
  const client = useQueryClient()
  const mutation = useMutation({
    retry: false,
    mutationFn: () => createBooking(line, quantity, start, typeOliveId),
    onSuccess: booking => {
      onCreated(booking)
      toast.success(t('bookingToast'))
      // Liste des réservations + calendrier ouvert seulement.
      // Ne pas invalider availability : le créneau vient d’être pris par NOUS,
      // un refetch afficherait à tort « saturé » pendant le succès.
      void client.invalidateQueries({ queryKey: ['bookings'] })
      void client.invalidateQueries({ queryKey: ['slots'] })
    },
    onError: reason => {
      onFailed(reason.message)
      toast.error(reason.message || t('common:actionFailed'))
      if (reason instanceof ApiError && reason.status === 403) refresh()
      if (reason instanceof ApiError && reason.status === 409) {
        void client.invalidateQueries({ queryKey: ['availability'] })
        void client.invalidateQueries({ queryKey: ['recommendations'] })
        void client.invalidateQueries({ queryKey: ['slots'] })
      }
    },
  })
  if (!user) return <button type="button" className="primary-button" disabled={pending} onClick={() => openLogin(returnTo)}>{t('loginToBook')}</button>
  if (user.role !== 'agriculteur') return <p className="field-hint">{t('farmerOnly')}</p>
  if (mutation.data) return null
  return <div>
    <p className="field-hint">{t('requestHelp')}</p>
    <button type="button" className="primary-button" disabled={mutation.isPending} aria-busy={mutation.isPending}
      onClick={() => mutation.mutate()}>
      {t(mutation.isPending ? 'sending' : 'requestBooking')}</button>
  </div>
}
