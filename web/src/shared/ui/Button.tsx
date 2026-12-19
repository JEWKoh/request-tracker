import type { ComponentProps } from 'react'

type ButtonProps = { variant?: 'primary' | 'secondary' } & ComponentProps<'button'>

// Primary is for the main action of a form. Secondary is for the other actions, such as Undo and Retry.
export function Button({ type = 'button', variant = 'primary', ...props }: ButtonProps) {
  return <button type={type} className={variant === 'secondary' ? 'button button-secondary' : 'button'} {...props} />
}
