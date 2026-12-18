'use client'

import { CreateRequestForm, EditRequestForm, RequestList, useRequests } from '../features/requests'
import { HistoryPanel, UndoButton } from '../features/history'
import { useUiStore } from '../shared/hooks/useUiStore'

export default function Page() {
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const { data } = useRequests()
  // Computed on each render from the query data, never stored.
  const selected = data?.requests.find((request) => request.id === selectedRequestId)

  return (
    <main>
      <h1>Request Tracker</h1>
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
            <>
              <EditRequestForm key={selected.id} request={selected} />
              <UndoButton key={selected.id} requestId={selected.id} />
              <HistoryPanel key={selected.id} requestId={selected.id} />
            </>
          )}
        </div>
      </div>
    </main>
  )
}
