import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { HttpClient } from '../../requests'
import { TrackerError } from '../../requests/api/TrackerClient'
import { created, createEngine, deferred, eventId, fakeHistoryFetch, REQUEST_A, updated } from '../../requests/testing'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { draftId, fakeDraftClient, renderWithDrafts } from '../testing'
import { DraftsPanel } from './DraftsPanel'
import { HistoryPanel } from './HistoryPanel'

const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

function threeEvents() {
  const engine = createEngine({
    events: [
      created(1, REQUEST_A, 'Fix login', 'Alice'),
      updated(2, REQUEST_A, { priority: 'high' }, 'Bob'),
      updated(3, REQUEST_A, { status: 'in_progress' }, 'Alice'),
    ],
  })
  return new HttpClient('http://history.test', fakeHistoryFetch(engine))
}

const createButtons = () => screen.findAllByRole('button', { name: /^Create draft/ })
// The page has other status regions, such as the one for the Drafts section, so each is read in its section.
const historyStatus = () => within(screen.getByRole('region', { name: 'History' })).getByRole('status')

describe('HistoryPanel create draft control', () => {
  it('T-5.49 shows one "Create draft" button per event, each with a distinct accessible name that starts with "Create draft"', async () => {
    renderWithDrafts(<HistoryPanel requestId={REQUEST_A} />, threeEvents(), fakeDraftClient())

    const buttons = await createButtons()

    expect(buttons).toHaveLength(3)
    for (const button of buttons) expect(button).toHaveTextContent(/^Create draft$/)
    expect(buttons[0]).toHaveAccessibleName(expect.stringContaining('Alice'))
    expect(buttons[1]).toHaveAccessibleName(expect.stringContaining('Bob'))
    // The time of each event is in its button's name, so a query by that time finds exactly one button.
    for (const [index, second] of [1, 2, 3].entries()) {
      const time = new Date(`2026-01-01T00:00:0${second}.000Z`).toLocaleString()
      const matches = screen.getAllByRole('button', { name: (name) => name.startsWith('Create draft') && name.includes(time) })
      expect(matches).toEqual([buttons[index]])
    }
  })

  it('T-5.49 keeps the button in the same list item as the event it branches from', async () => {
    renderWithDrafts(<HistoryPanel requestId={REQUEST_A} />, threeEvents(), fakeDraftClient())

    const items = await screen.findAllByRole('listitem')

    expect(items).toHaveLength(3)
    for (const item of items) expect(within(item).getAllByRole('button', { name: /^Create draft/ })).toHaveLength(1)
    expect(within(items[1]).getByRole('button')).toHaveAccessibleName(expect.stringContaining('Bob'))
  })

  it('T-5.50 sends the "Viewing as" actor and the event id, then announces "Draft created." and keeps a reference', async () => {
    const user = userEvent.setup()
    useUiStore.getState().setViewingAs('Bob')
    const draftClient = fakeDraftClient()
    renderWithDrafts(<HistoryPanel requestId={REQUEST_A} />, threeEvents(), draftClient)

    await user.click((await createButtons())[1])

    expect(draftClient.createDraft).toHaveBeenCalledTimes(1)
    expect(draftClient.createDraft).toHaveBeenCalledWith(REQUEST_A, { actor: 'Bob', eventId: eventId(2) })
    await waitFor(() => expect(historyStatus()).toHaveTextContent('Draft created.'))
    expect(useUiStore.getState().drafts).toEqual([{ draftId: draftId(1), requestId: REQUEST_A, branchEventId: eventId(2) }])
  })

  it('T-5.50 shows a Merge control for the new draft in the Drafts section', async () => {
    const user = userEvent.setup()
    renderWithDrafts(
      <>
        <HistoryPanel requestId={REQUEST_A} />
        <DraftsPanel requestId={REQUEST_A} />
      </>,
      threeEvents(),
      fakeDraftClient(),
    )
    const drafts = screen.getByRole('region', { name: 'Drafts' })
    expect(within(drafts).queryByRole('button', { name: /^Merge draft/ })).not.toBeInTheDocument()

    await user.click((await createButtons())[0])

    expect(await within(drafts).findByRole('button', { name: /^Merge draft/ })).toBeEnabled()
  })

  it('T-5.50 waits for history: every Create draft button is disabled while the call is pending, and a double click sends one call', async () => {
    const user = userEvent.setup()
    const draftClient = fakeDraftClient()
    const gate = deferred()
    const realCreate = draftClient.createDraft.getMockImplementation()
    draftClient.createDraft.mockImplementation(async (...args) => {
      await gate.promise
      return realCreate!(...args)
    })
    renderWithDrafts(<HistoryPanel requestId={REQUEST_A} />, threeEvents(), draftClient)
    const buttons = await createButtons()

    await user.dblClick(buttons[0])

    expect(draftClient.createDraft).toHaveBeenCalledTimes(1)
    for (const button of buttons) expect(button).toBeDisabled()
    expect(historyStatus()).toBeEmptyDOMElement()
    expect(useUiStore.getState().drafts).toEqual([])

    gate.release()

    await waitFor(() => expect(historyStatus()).toHaveTextContent('Draft created.'))
    for (const button of buttons) expect(button).toBeEnabled()
  })

  it.each([
    ['a network error', new TrackerError({ kind: 'network', message: GENERIC_MESSAGE })],
    ['an invalid response', new TrackerError({ kind: 'invalid_response', message: GENERIC_MESSAGE })],
    ['a 404', new TrackerError({ kind: 'api', status: 404, code: 'not_found', message: 'Event not found.' })],
  ])('T-5.50 shows the message in an alert, and keeps no draft or Merge control, after %s', async (_name, error) => {
    const user = userEvent.setup()
    const draftClient = fakeDraftClient()
    draftClient.createDraft.mockRejectedValue(error)
    renderWithDrafts(
      <>
        <HistoryPanel requestId={REQUEST_A} />
        <DraftsPanel requestId={REQUEST_A} />
      </>,
      threeEvents(),
      draftClient,
    )

    await user.click((await createButtons())[0])

    expect(await screen.findByRole('alert')).toHaveTextContent(error.message)
    expect(screen.queryByRole('button', { name: /^Merge draft/ })).not.toBeInTheDocument()
    expect(historyStatus()).toBeEmptyDOMElement()
    expect(useUiStore.getState().drafts).toEqual([])
    for (const button of await createButtons()) expect(button).toBeEnabled()
  })

  it('T-5.50 shows the generic message when the call throws something that is not a TrackerError', async () => {
    const user = userEvent.setup()
    const draftClient = fakeDraftClient()
    draftClient.createDraft.mockRejectedValue(new Error('boom: internal detail'))
    renderWithDrafts(<HistoryPanel requestId={REQUEST_A} />, threeEvents(), draftClient)

    await user.click((await createButtons())[0])

    expect(await screen.findByRole('alert')).toHaveTextContent(GENERIC_MESSAGE)
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument()
  })

  it('T-5.53 shows no "Create draft" button and no Drafts section when there is no draft client, as in demo mode', async () => {
    renderWithDrafts(
      <>
        <HistoryPanel requestId={REQUEST_A} />
        <DraftsPanel requestId={REQUEST_A} />
      </>,
      threeEvents(),
      null,
    )

    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Drafts' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
