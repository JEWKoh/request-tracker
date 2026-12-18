import { useId, type ComponentProps } from 'react'

type InputProps = { label: string; error?: string | null } & Omit<ComponentProps<'input'>, 'id'>

// A labelled input. The error text is linked to the input through aria-describedby.
export function Input({ label, error, ...props }: InputProps) {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} {...props} />
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  )
}
