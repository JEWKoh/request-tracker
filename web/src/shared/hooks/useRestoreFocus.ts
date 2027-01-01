import { useEffect, useRef } from 'react'

// A button that disables itself while its call is pending loses the focus in a browser. This hook gives
// the focus back when the call ends, if the button had it when the call began and the user has not moved it
// elsewhere. The button keeps `disabled`, so it still cannot be pressed twice. Put the returned ref on the button.
export function useRestoreFocus(pending: boolean) {
  const ref = useRef<HTMLButtonElement>(null)
  const hadFocus = useRef(false)
  const wasPending = useRef(false)

  // Read while rendering, before the browser applies `disabled` and moves the focus.
  if (pending && !wasPending.current) hadFocus.current = document.activeElement === ref.current

  useEffect(() => {
    const ended = wasPending.current && !pending
    wasPending.current = pending
    if (!ended || !hadFocus.current) return
    hadFocus.current = false
    const active = document.activeElement
    if (!active || active === document.body) ref.current?.focus()
  }, [pending])

  return ref
}
