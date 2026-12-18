// A polite live region for screen readers. It is always in the page, so screen readers
// register it before the first message, and it is hidden visually only.
export function LiveUpdates({ message }: { message: string }) {
  return (
    <p role="status" aria-live="polite" className="visually-hidden">
      {message}
    </p>
  )
}
