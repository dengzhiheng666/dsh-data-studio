import { Button } from './ui.jsx'

/**
 * Primary creation / run action used across the workspaces.
 *
 * The button performs its advertised action on the first click. Agent help
 * for a primary action starts from the global right-click reference menu; it
 * must not hide behind an unlabelled left-click menu. Only the two dedicated
 * workflows (dashboard layout optimisation and report generation) send a
 * one-click agent request.
 */
export default function ActionMenuButton({ action, prompt, menuTitle, onManual, onClick, children, ...rest }) {
  return (
    <Button
      {...rest}
      data-kds-kind="action"
      data-kds-action={action || 'action'}
      onClick={onClick || onManual}
    >
      {children}
    </Button>
  )
}
