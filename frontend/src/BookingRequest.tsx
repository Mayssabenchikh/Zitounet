import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, createBooking } from './api'
import { useAuth } from './Auth'
import type { Booking } from './types'

export default function BookingRequest({ line, quantity, start, onCreated, onFailed, returnTo }: {
  line: number; quantity: string; start: string; onCreated: (booking: Booking) => void
  onFailed: (message: string) => void
  returnTo: string
}) {
  const { t } = useTranslation('auth')
  const { user, pending, openLogin, refresh } = useAuth()
  const client = useQueryClient()
  const mutation = useMutation({ retry: false, mutationFn: () => createBooking(line, quantity, start),
    onSuccess: booking => { onCreated(booking); void client.invalidateQueries({ queryKey: ['bookings'] });
      void client.invalidateQueries({ queryKey: ['availability'] }); void client.invalidateQueries({ queryKey: ['recommendations'] });
      void client.invalidateQueries({ queryKey: ['slots'] }) },
    onError: reason => {
      onFailed(reason.message)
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
    <button type="button" className="primary-button" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
      {t(mutation.isPending ? 'sending' : 'requestBooking')}</button>
  </div>
}
