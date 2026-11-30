import { useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { proposalHref } from './AlternativeRequest'
import { useAuth } from './Auth'
import { date } from './format'
import { Icon } from './Visuals'
import { usePrivateQuery } from './workspace'
import { getNotifications, readNotification } from './workspaceApi'

export default function NotificationsMenu({ className = '' }: { className?: string }) {
  const { t, i18n } = useTranslation(['workspace', 'farmer', 'common', 'insights'])
  const { user } = useAuth()
  const client = useQueryClient()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const latest = usePrivateQuery(['notifications', 1], signal => getNotifications(1, signal))
  const unread = usePrivateQuery(['notifications-unread-count'], signal => getNotifications(1, signal, true))
  const unreadCount = unread.data?.count ?? 0
  const items = latest.data?.results.slice(0, 8) ?? []
  const language = i18n.resolvedLanguage ?? 'fr'

  useEffect(() => { setOpen(false) }, [location.pathname, location.search, location.hash])

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const timer = window.setTimeout(() => document.addEventListener('pointerdown', outside), 0)
    document.addEventListener('keydown', escape)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  async function markRead(id: number) {
    setBusyId(id)
    setError('')
    try {
      await readNotification(id)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['private', user?.id, 'notifications'] }),
        client.invalidateQueries({ queryKey: ['private', user?.id, 'notifications-unread-count'] }),
      ])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:sessionError'))
    } finally { setBusyId(null) }
  }

  const label = `${t('notifications')}${unreadCount ? `, ${t('farmer:unreadCount', { count: unreadCount })}` : ''}`

  return <div className={`notifications-menu ${className}`.trim()} ref={root}>
    <button ref={button} type="button" className="notifications-menu-trigger"
      aria-label={label} aria-expanded={open} aria-controls={menuId}
      onClick={() => setOpen(value => !value)}>
      <Icon name="bell" />
      {unreadCount > 0 && <span className="notifications-menu-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
    </button>
    {open && <div id={menuId} className="notifications-menu-panel" role="region" aria-label={t('notifications')}>
      <header className="notifications-menu-head">
        <h2>{t('notifications')}</h2>
        {unreadCount > 0 && <span>{t('farmer:unreadCount', { count: unreadCount })}</span>}
      </header>
      {error && <p role="alert" className="error">{error}</p>}
      {latest.isPending && <p role="status">{t('common:loading')}</p>}
      {latest.error && <p role="alert" className="error">{latest.error.message}</p>}
      {!latest.isPending && !latest.error && items.length === 0 && <p className="notifications-menu-empty">{t('noNotifications')}</p>}
      <ul className="notifications-menu-list">
        {items.map(notification => <li key={notification.id} data-unread={!notification.lu_le || undefined}>
          <div className="notifications-menu-item">
            <p>{notification.message}</p>
            <span className={`notifications-menu-status ${notification.lu_le ? 'is-read' : 'is-unread'}`}>
              {t(notification.lu_le ? 'read' : 'unread')}
            </span>
            <time dateTime={notification.created_at}>{date(notification.created_at, language)}</time>
            {notification.proposition?.huilerie_id && (
              <Link to={proposalHref(notification.proposition)} className="notifications-menu-link"
                onClick={() => setOpen(false)}>{t('insights:viewProposal')}</Link>
            )}
          </div>
          {!notification.lu_le && <button type="button" className="notifications-menu-read"
            disabled={busyId === notification.id} aria-label={t('markRead')}
            onClick={() => void markRead(notification.id)}>✓</button>}
        </li>)}
      </ul>
    </div>}
  </div>
}
