import { Button } from './ui.jsx'
import { useStudio } from './studio-context.js'

/**
 * A primary creation button with an explicit choice:
 * manual action (the original click behavior) or a DSH-assisted request.
 * Both left click and right click open the same menu.
 */
export default function ActionMenuButton({ action, menuTitle, prompt, onManual, children, onClick, onContextMenu, ...rest }) {
  const studio = useStudio()
  const title = menuTitle || rest['aria-label'] || rest.title || (typeof children === 'string' ? children : '')
  function openMenu(event) {
    event.preventDefault()
    event.stopPropagation()
    studio.openActionMenu?.(event.currentTarget, { action, title, prompt, onManual })
  }
  return (
    <Button {...rest} data-kds-kind="action" data-kds-action={action || 'action'} onClick={openMenu} onContextMenu={openMenu}>
      {children}
    </Button>
  )
}
