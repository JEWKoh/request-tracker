'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { StatusBar } from '../features/health'
import { CreateRequestForm, DemoBanner, EditRequestForm, RequestList, useRequests, ViewingAsSelect } from '../features/requests'
import { DraftsPanel, HistoryPanel, UndoButton } from '../features/history'
import { LiveUpdates, useLiveConnection, useLiveEvents } from '../features/realtime'
import { RunStatus, RunStatusNotice } from '../features/workflow'
import { useUiStore } from '../shared/hooks/useUiStore'

export default function Page() {
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const { data } = useRequests()
  const announcement = useLiveEvents()
  const realtime = useLiveConnection()
  // Computed on each render from the query data, never stored.
  const selected = data?.requests.find((request) => request.id === selectedRequestId)
  // The edit form starts a new draft whenever the values it shows change, such as after an undo.
  const formKey = selected && JSON.stringify([selected.title, selected.priority, selected.status, selected.assignee])

  const detailHeading = useRef<HTMLHeadingElement>(null)
  const [focusRequests, setFocusRequests] = useState(0)

  // On a narrow screen the detail area is below the list, so a selection moves focus to its heading.
  // On a wide screen both are in view and focus stays on the row. The width is read for this behaviour
  // only. The layout itself is CSS. The 767.98px is the `min-width: 768px` breakpoint in globals.css, and
  // a test checks that the two agree.
  function handleSelect() {
    if (window.matchMedia?.('(max-width: 767.98px)').matches) setFocusRequests((count) => count + 1)
  }

  // Runs after the commit that renders the detail area, so the heading exists. A live event that
  // changes the selected request does not change the counter, so it never moves focus.
  useEffect(() => {
    if (focusRequests === 0) return
    detailHeading.current?.focus()
    detailHeading.current?.scrollIntoView?.()
  }, [focusRequests])

  return (
    <main>
      <header>
        <h1>Request Tracker</h1>
        <ViewingAsSelect />
        <DemoBanner />
        <StatusBar realtime={realtime} />
        <LiveUpdates message={announcement} />
      </header>
      <div className="layout">
        <div>
          <CreateRequestForm />
          <section aria-labelledby="requests-heading">
            <h2 id="requests-heading">Requests</h2>
            <RunStatusNotice />
            <RequestList onSelect={handleSelect} extra={(request) => <RunStatus requestId={request.id} />} />
          </section>
        </div>
        <div>
          {!selected && <p>Select a request to edit it and see its history.</p>}
          {selected && (
            <Fragment key={selected.id}>
              <EditRequestForm key={formKey} request={selected} headingRef={detailHeading} />
              <UndoButton requestId={selected.id} />
              <HistoryPanel requestId={selected.id} />
              <DraftsPanel requestId={selected.id} />
            </Fragment>
          )}
        </div>
      </div>
    </main>
  )
}
