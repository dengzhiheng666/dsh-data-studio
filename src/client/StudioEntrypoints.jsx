import css from './styles.css'
import { Icon } from './ui.jsx'
import DataStudioPage from './DataStudioPage.jsx'

export const STUDIO_TAB_KIND = 'dsh-data-studio'

/** The right-sidebar tab body. The conversation stays visible beside it. */
export function SidebarStudioPage({ sessionId, ctx, t }) {
  return <DataStudioPage sessionId={sessionId} ctx={ctx} t={t} surface="sidebar" />
}

/** Compact header control for reopening the docked Data Studio tab. */
export function StudioHeaderButton({ ctx, t }) {
  function toggle() {
    try {
      const active = ctx.sidebarRight.active()
      if (active?.kind === STUDIO_TAB_KIND && ctx.sidebarRight.isExpanded()) {
        ctx.sidebarRight.hide(active.id)
        return
      }
      ctx.sidebarRight.openTab(STUDIO_TAB_KIND)
    } catch { /* the right sidebar may not be ready yet on a blank session */ }
  }
  return (
    <>
      <style>{css}</style>
      <button type="button" className="kds-header-trigger" title={t('openStudio')} aria-label={t('openStudio')} onClick={toggle}>
        <Icon name="database" size={14} />
        <span>{t('openStudioShort')}</span>
      </button>
    </>
  )
}
