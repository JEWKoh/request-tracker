import { useId, type ComponentProps } from 'react'

type SelectProps = {
  label: string
  options: readonly { value: string; label: string }[]
} & Omit<ComponentProps<'select'>, 'id' | 'children'>

export function Select({ label, options, ...props }: SelectProps) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
