import type { ReactNode } from 'react'

export const metadata = { title: 'Request Tracker' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
