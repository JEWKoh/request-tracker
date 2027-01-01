'use client'

import { useRestoreFocus } from '../../../shared/hooks/useRestoreFocus'
import { Button } from '../../../shared/ui/Button'
import { errorMessage } from '../../requests'
import { useEvents } from '../hooks/useEvents'
import { useUndo } from '../hooks/useUndo'
import { canUndo } from '../lib/canUndo'

export function UndoButton({ requestId }: { requestId: string }) {
  const { data: events } = useEvents(requestId)
  const undo = useUndo()
  const button = useRestoreFocus(undo.isPending)

  return (
    <div>
      <Button ref={button} variant="secondary" disabled={!events || !canUndo(events) || undo.isPending} onClick={() => undo.mutate(requestId)}>
        Undo last change
      </Button>
      {undo.isError && <p role="alert">{errorMessage(undo.error)}</p>}
    </div>
  )
}
