'use client'

import { Fragment } from 'react'
import { CreateRequestForm, DemoBanner, EditRequestForm, RequestList, useRequests, ViewingAsSelect } from '../features/requests'
import { HistoryPanel, UndoButton, useEvents } from '../features/history'
import { useUiStore } from '../shared/hooks/useUiStore'

export default function Page() {
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const { data } = useRequests()
  // Computed on each render from the query data, never stored.
  const selected = data?.requests.find((request) => request.id === selectedRequestId)
  const { data: events } = useEvents(selected?.id ?? null)
  // The edit form starts a new draft when a change arrives from outside it, such as an undo.
  const latestSeq = events?.at(-1)?.seq

  return (
    <main>
      <header>
        <h1>Request Tracker</h1>
        <ViewingAsSelect />
        <DemoBanner />
      </header>
      <div className="layout">
        <div>
          <CreateRequestForm />
          <section aria-labelledby="requests-heading">
            <h2 id="requests-heading">Requests</h2>
            <RequestList />
          </section>
        </div>
        <div>
          {selected && (
            <Fragment key={selected.id}>
              <EditRequestForm key={latestSeq} request={selected} />
              <UndoButton requestId={selected.id} />
              <HistoryPanel requestId={selected.id} />
            </Fragment>
          )}
        </div>
      </div>
    </main>
  )
}
