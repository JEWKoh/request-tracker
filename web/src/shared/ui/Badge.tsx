import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'info' | 'success' | 'danger'

// The colour is decoration. The text always carries the meaning.
export function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}
