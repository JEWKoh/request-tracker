import { useState } from 'react'
import { validateRequestFields } from '../lib/validateRequestFields'

// Decides when the title error shows. The error shows after the field has lost focus once and the
// user has typed in it, or after a submit attempt. Once it shows, it follows the title as the user types.
export function useTitleValidation(title: string) {
  const [touched, setTouched] = useState(false)
  const [typed, setTyped] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const message = validateRequestFields({ title }).title

  return {
    error: (touched && typed) || submitted ? message : undefined,
    onBlur: () => setTouched(true),
    markTyped: () => setTyped(true),
    markSubmitted: () => setSubmitted(true),
    reset: () => {
      setTouched(false)
      setTyped(false)
      setSubmitted(false)
    },
    // The current message, whether or not it shows yet.
    validate: () => message,
  }
}
