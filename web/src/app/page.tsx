'use client'

import { Fragment } from 'react'
import { CreateRequestForm, DemoBanner, EditRequestForm, RequestList, useRequests, ViewingAsSelect } from '../features/requests'
import { HistoryPanel, UndoButton } from '../features/history'
import { LiveUpdates, useLiveEvents } from '../features/realtime'
import { RunStatus, RunStatusNotice } from '../features/workflow'
import { useUiStore } from '../shared/hooks/useUiStore'

export default function Page() {
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const { data } = useRequests()
  const announcement = useLiveEvents()
  // Computed on each render from the query data, never stored.
  const selected = data?.requests.find((request) => request.id === selectedRequestId)
  // The edit form starts a new draft whenever the values it shows change, such as after an undo.
  const formKey = selected && JSON.stringify([selected.title, selected.priority, selected.status, selected.assignee])

  return (
    <main>
      <header>
        <h1>Request Tracker</h1>
        <ViewingAsSelect />
        <DemoBanner />
        <LiveUpdates message={announcement} />
      </header>
      <div className="layout">
        <div>
          <CreateRequestForm />
          <section aria-labelledby="requests-heading">
            <h2 id="requests-heading">Requests</h2>
            <RunStatusNotice />
            <RequestList extra={(request) => <RunStatus requestId={request.id} />} />
          </section>
        </div>
        <div>
          {selected && (
            <Fragment key={selected.id}>
              <EditRequestForm key={formKey} request={selected} />
              <UndoButton requestId={selected.id} />
              <HistoryPanel requestId={selected.id} />
            </Fragment>
          )}
        </div>
      </div>
    </main>
  )
}
