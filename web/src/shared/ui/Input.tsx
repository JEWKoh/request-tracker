import { useId, type ComponentProps } from 'react'

type InputProps = { label: string; error?: string | null; hint?: string; count?: string } & Omit<ComponentProps<'input'>, 'id'>

// A labelled input. The error text, then the hint, are linked to the input through aria-describedby.
// The count is plain text and is not linked.
export function Input({ label, error, hint, count, ...props }: InputProps) {
  const id = useId()
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = [error ? errorId : undefined, hint ? hintId : undefined].filter(Boolean).join(' ') || undefined
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...props} />
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {count && <p className="field-count">{count}</p>}
    </div>
  )
}
