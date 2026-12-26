import { dictionaries } from './i18n.js'
import { Icon } from './ui.jsx'
import { STUDIO_TAB_KIND, SidebarStudioPage, StudioHeaderButton } from './StudioEntrypoints.jsx'

const NS = 'kungfuDataStudioUi'

export const inject = ['slots', 'locale', 'connection', 'sidebarRight', 'sidebarRightTabs', 'conversation', 'sessions']

export function apply(ctx) {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-data-studio: locale')

  // A real right-sidebar tab type. It is session-scoped, so it reads the same
  // working directory as the chat beside it and leaves the native composer
  // visible while the user works on the Data Studio surface.
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: STUDIO_TAB_KIND,
    kind: STUDIO_TAB_KIND,
    keepMounted: true,
    title: () => t('nav'),
    guide: [{
      id: 'data-studio',
      order: 30,
      title: () => t('nav'),
      description: () => t('guideDescription'),
      icon: (props) => <Icon name="database" size={props?.size ?? 16} />,
    }],
  }), 'dsh-data-studio: right-sidebar tab type')

  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: STUDIO_TAB_KIND,
    locale: NS,
  }, (props) => <SidebarStudioPage {...props} ctx={ctx} t={t} />))

  // A compact header action keeps the surface one click away after closing
  // the tab, and works for every conversation without relying on a global page.
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities',
    id: 'dsh-data-studio-open',
    order: 24,
    locale: NS,
  }, () => <StudioHeaderButton ctx={ctx} t={t} />))

  // First load opens the docked tab for the session already on screen. If no
  // conversation is active yet, the header button and right-sidebar guide entry
  // remain the entry points.
  ctx.effect(() => {
    let stopped = false
    const timer = setTimeout(() => {
      if (stopped) return
      try {
        if (ctx.sidebarRight.mounted?.getSnapshot?.()) ctx.sidebarRight.openTab(STUDIO_TAB_KIND)
      } catch { /* no on-screen session yet */ }
    }, 700)
    return () => { stopped = true; clearTimeout(timer) }
  }, 'dsh-data-studio: open right-sidebar tab on load')
}
