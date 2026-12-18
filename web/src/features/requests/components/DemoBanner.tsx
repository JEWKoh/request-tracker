'use client'

import { useSyncExternalStore } from 'react'
import { DemoClient } from '../api/DemoClient'
import { useTrackerClient } from '../api/TrackerClientProvider'

const BANNER_TEXT = 'Demo mode: services are simulated in your browser'
const RESET_TEXT = 'Saved demo data was invalid and has been reset'
const NOT_SAVED_TEXT = "Changes can't be saved in this browser and will be lost on refresh."

const neverChanges = () => () => {}

// The server-side render of the static export has no saved data and no failed saves.
// Both notices are read with a server snapshot of false, so the first browser render matches it.
function DemoNotices({ client }: { client: DemoClient }) {
  const resetOnLoad = useSyncExternalStore(neverChanges, () => client.resetOnLoad, () => false)
  const saveFailed = useSyncExternalStore(client.onSaveFailed, () => client.saveFailed, () => false)

  return (
    <div className="demo-banner">
      <p>{BANNER_TEXT}</p>
      <div role="status">
        {resetOnLoad && <p>{RESET_TEXT}</p>}
        {saveFailed && <p>{NOT_SAVED_TEXT}</p>}
      </div>
    </div>
  )
}

// Shown only when the app runs on the DemoClient, which createTrackerClient picks in demo mode.
export function DemoBanner() {
  const client = useTrackerClient()
  return client instanceof DemoClient ? <DemoNotices client={client} /> : null
}
