import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { HttpClient, RequestList, requestsQueryKey } from '../../requests'
import { TrackerError } from '../../requests/api/TrackerClient'
import { created, createEngine, deferred, eventId, fakeHistoryFetch, REQUEST_A, REQUEST_B, updated } from '../../requests/testing'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { eventsQueryKey } from '../hooks/useEvents'
import { conflicted, draftId, fakeDraftClient, merged, renderWithDrafts } from '../testing'
import { DraftsPanel } from './DraftsPanel'

const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

function setup() {
  const engine = createEngine({
    events: [
      created(1, REQUEST_A, 'Fix login', 'Alice'),
      updated(2, REQUEST_A, { priority: 'high' }, 'Bob'),
      created(3, REQUEST_B, 'Add export', 'Alice'),
    ],
  })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  return { engine, client }
}

function addDraft(n: number, requestId = REQUEST_A, branchEventId = eventId(1)) {
  useUiStore.getState().addDraft({ draftId: draftId(n), requestId, branchEventId })
}

const drafts = () => screen.getByRole('region', { name: 'Drafts' })
const mergeButtons = () => within(drafts()).findAllByRole('button', { name: /^Merge draft/ })

describe('DraftsPanel', () => {
  it('T-5.51 lists only the drafts of its own request, each with a "Merge draft" button', async () => {
    const { client } = setup()
    addDraft(1)
    addDraft(2, REQUEST_B, eventId(3))
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient())

    const buttons = await mergeButtons()

    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveTextContent(/^Merge draft$/)
    expect(within(drafts()).getAllByRole('listitem')).toHaveLength(1)
  })

  it('T-5.51 tells two drafts apart by the event each one branched from, in the name of each Merge button', async () => {
    const { client } = setup()
    addDraft(1, REQUEST_A, eventId(1))
    addDraft(2, REQUEST_A, eventId(2))
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient())

    const [first, second] = await mergeButtons()

    // The events load after the first render, so the names fill in a moment later.
    await waitFor(() => expect(first).toHaveAccessibleName(expect.stringContaining('Alice')))
    expect(second).toHaveAccessibleName(expect.stringContaining('Bob'))
    expect(first).toHaveTextContent(/^Merge draft$/)
    expect(second).toHaveTextContent(/^Merge draft$/)
  })

  it('T-5.51 says there are no drafts when the request has none', async () => {
    const { client } = setup()
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient())

    expect(within(drafts()).getByText('No drafts for this request yet.')).toBeInTheDocument()
    expect(within(drafts()).queryByRole('button')).not.toBeInTheDocument()
  })

  it('T-5.51 merges with the "Viewing as" actor and no resolutions, announces "Draft merged.", removes the reference and refetches', async () => {
    const user = userEvent.setup()
    useUiStore.getState().setViewingAs('Bob')
    const { client } = setup()
    addDraft(1)
    const event = updated(4, REQUEST_A, { status: 'done' }, 'Bob')
    const draftClient = fakeDraftClient(merged(event))
    const { queryClient } = renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, draftClient)
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    await user.click((await mergeButtons())[0])

    await waitFor(() => expect(within(drafts()).getByRole('status')).toHaveTextContent('Draft merged.'))
    expect(draftClient.mergeDraft).toHaveBeenCalledTimes(1)
    expect(draftClient.mergeDraft).toHaveBeenCalledWith(draftId(1), { actor: 'Bob' })
    expect(useUiStore.getState().drafts).toEqual([])
    expect(within(drafts()).queryByRole('button', { name: /^Merge draft/ })).not.toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: requestsQueryKey })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: eventsQueryKey(REQUEST_A) })
  })

  it('T-5.51 announces "Nothing to merge." for a merge with no event, and still removes the reference', async () => {
    const user = userEvent.setup()
    const { client } = setup()
    addDraft(1)
    const { queryClient } = renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient(merged(null)))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    await user.click((await mergeButtons())[0])

    await waitFor(() => expect(within(drafts()).getByRole('status')).toHaveTextContent('Nothing to merge.'))
    expect(useUiStore.getState().drafts).toEqual([])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: requestsQueryKey })
  })

  it('T-5.51 moves focus to the Drafts heading when a merge finishes, because the Merge button is gone', async () => {
    const user = userEvent.setup()
    const { client } = setup()
    addDraft(1)
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient(merged(null)))

    await user.click((await mergeButtons())[0])

    await waitFor(() => expect(within(drafts()).getByRole('heading', { name: 'Drafts' })).toHaveFocus())
  })

  it.each([
    ['a network error', new TrackerError({ kind: 'network', message: GENERIC_MESSAGE })],
    ['an invalid response', new TrackerError({ kind: 'invalid_response', message: GENERIC_MESSAGE })],
    ['an already merged draft', new TrackerError({ kind: 'api', status: 409, code: 'conflict', message: 'This draft is already merged.' })],
  ])('T-5.51 shows the message in an alert after %s, and keeps the draft so the user can try again', async (_name, error) => {
    const user = userEvent.setup()
    const { client } = setup()
    addDraft(1)
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, fakeDraftClient(error))

    await user.click((await mergeButtons())[0])

    expect(await within(drafts()).findByRole('alert')).toHaveTextContent(error.message)
    expect(useUiStore.getState().drafts).toHaveLength(1)
    expect(within(drafts()).getByRole('button', { name: /^Merge draft/ })).toBeEnabled()
  })

  it('T-5.51 renders nothing without a draft client', () => {
    const { client } = setup()
    addDraft(1)
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, null)

    expect(screen.queryByRole('region', { name: 'Drafts' })).not.toBeInTheDocument()
  })

  it('T-5.52 leaves the list as it was, and the button disabled, until history answers', async () => {
    const user = userEvent.setup()
    const { engine, client } = setup()
    addDraft(1)
    const gate = deferred()
    const draftClient = fakeDraftClient()
    draftClient.mergeDraft.mockImplementation(async () => {
      await gate.promise
      const outcome = engine.update(REQUEST_A, { actor: 'Alice', changes: { status: 'done' } })
      if (!outcome.ok) throw new Error('the fake merge could not update')
      return merged(outcome.value)
    })
    renderWithDrafts(
      <>
        <RequestList />
        <DraftsPanel requestId={REQUEST_A} />
      </>,
      client,
      draftClient,
    )
    const row = await screen.findByRole('button', { name: /Fix login/ })
    expect(within(row).getByText('Open')).toBeInTheDocument()
    const button = (await mergeButtons())[0]

    await user.dblClick(button)

    expect(draftClient.mergeDraft).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    expect(within(row).getByText('Open')).toBeInTheDocument()
    expect(within(row).queryByText('Done')).not.toBeInTheDocument()
    expect(within(drafts()).getByRole('status')).toBeEmptyDOMElement()
    expect(useUiStore.getState().drafts).toHaveLength(1)

    gate.release()

    expect(await within(row).findByText('Done')).toBeInTheDocument()
    // The merge call finishes just after the list is refetched, so the message follows the new value.
    await waitFor(() => expect(within(drafts()).getByRole('status')).toHaveTextContent('Draft merged.'))
  })

  it('T-5.64 disables the Merge button of every other draft while a conflict screen is open, and enables them again after Cancel', async () => {
    const user = userEvent.setup()
    const { client } = setup()
    addDraft(1, REQUEST_A, eventId(1))
    addDraft(2, REQUEST_A, eventId(2))
    const draftClient = fakeDraftClient(conflicted({ field: 'assignee', mine: 'Bob', theirs: 'on-call' }))
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, draftClient)
    const [first, second] = await mergeButtons()
    expect(second).toBeEnabled()

    await user.click(first)
    const screenRegion = await screen.findByRole('region', { name: 'Resolve conflicts' })

    expect(first).toBeDisabled()
    expect(second).toBeDisabled()
    await user.click(second)
    expect(draftClient.mergeDraft).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('region', { name: 'Resolve conflicts' })).toHaveLength(1)

    await user.click(within(screenRegion).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument()
    expect(first).toBeEnabled()
    expect(second).toBeEnabled()
  })

  it('T-5.64 disables the Merge button of every other draft while a merge call is pending, and enables the one left after the answer', async () => {
    const user = userEvent.setup()
    const { client } = setup()
    addDraft(1, REQUEST_A, eventId(1))
    addDraft(2, REQUEST_A, eventId(2))
    const gate = deferred()
    const draftClient = fakeDraftClient()
    draftClient.mergeDraft.mockImplementation(async () => {
      await gate.promise
      return merged(null)
    })
    renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, draftClient)
    const [first, second] = await mergeButtons()

    await user.click(first)

    expect(first).toBeDisabled()
    expect(second).toBeDisabled()
    await user.click(second)
    expect(draftClient.mergeDraft).toHaveBeenCalledTimes(1)

    gate.release()

    await waitFor(() => expect(within(drafts()).getByRole('status')).toHaveTextContent('Nothing to merge.'))
    expect(within(drafts()).getAllByRole('button', { name: /^Merge draft/ })).toHaveLength(1)
    expect(second).toBeEnabled()
  })
})
