'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRestoreFocus } from '../../../shared/hooks/useRestoreFocus'
import { Button } from '../../../shared/ui/Button'
import type { Conflict, Resolutions } from '../../requests'
import { conflictValue, FIELD_LABELS } from '../lib/conflictValue'

// Asks the user to choose, for each field that changed on both sides, the draft's value or the current
// value. It is a section of the page, not a route or a dialog. The choices are local state and start empty
// each time the screen is shown, because the parent gives it a new key for each list of conflicts.
// Every value is rendered as React text, never as HTML.
export function ConflictScreen({
  conflicts,
  pending,
  onComplete,
  onCancel,
}: {
  conflicts: Conflict[]
  pending: boolean
  onComplete: (resolutions: Resolutions) => void
  onCancel: () => void
}) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const completeButton = useRestoreFocus(pending)
  const [choices, setChoices] = useState<Resolutions>({})
  // history checks the choices again. This check only saves the user a request that would be refused.
  const allChosen = conflicts.every((conflict) => choices[conflict.field] !== undefined)

  useEffect(() => heading.current?.focus(), [])

  return (
    <section className="conflict-screen" aria-labelledby={headingId}>
      <h3 id={headingId} ref={heading} tabIndex={-1}>
        Resolve conflicts
      </h3>
      <p>These fields changed in the draft and in the request. Choose the value to keep for each one.</p>
      {conflicts.map((conflict) => (
        <fieldset key={conflict.field} className="conflict-field">
          <legend>{FIELD_LABELS[conflict.field]}</legend>
          {(['mine', 'theirs'] as const).map((side) => (
            <label key={side} className="conflict-option">
              <input
                type="radio"
                name={`${headingId}-${conflict.field}`}
                checked={choices[conflict.field] === side}
                onChange={() => setChoices((current) => ({ ...current, [conflict.field]: side }))}
              />
              <span>
                {side === 'mine' ? 'My draft: ' : 'Current request: '}
                {conflictValue(conflict.field, conflict[side])}
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      <div className="conflict-actions">
        <Button ref={completeButton} disabled={!allChosen || pending} onClick={() => onComplete(choices)}>
          Complete merge
        </Button>
        <Button variant="secondary" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  )
}
