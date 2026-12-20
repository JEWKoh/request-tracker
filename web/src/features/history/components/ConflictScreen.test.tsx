import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { HttpClient } from '../../requests'
import type { Conflict } from '../../requests'
import { TrackerError } from '../../requests/api/TrackerClient'
import { created, createEngine, deferred, eventId, fakeHistoryFetch, REQUEST_A } from '../../requests/testing'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { conflicted, draftId, fakeDraftClient, merged, renderWithDrafts } from '../testing'
import { DraftsPanel } from './DraftsPanel'

const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

const ASSIGNEE: Conflict = { field: 'assignee', mine: 'Bob', theirs: 'on-call' }
const PRIORITY: Conflict = { field: 'priority', mine: 'high', theirs: 'low' }

function setup(...mergeResponses: Parameters<typeof fakeDraftClient>) {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  useUiStore.getState().addDraft({ draftId: draftId(1), requestId: REQUEST_A, branchEventId: eventId(1) })
  const draftClient = fakeDraftClient(...mergeResponses)
  const view = renderWithDrafts(<DraftsPanel requestId={REQUEST_A} />, client, draftClient)
  return { draftClient, user: userEvent.setup(), ...view }
}

const screenRegion = () => screen.getByRole('region', { name: 'Resolve conflicts' })
const mergeButton = () => screen.findByRole('button', { name: /^Merge draft/ })
const complete = () => within(screenRegion()).getByRole('button', { name: 'Complete merge' })
const group = (name: string) => within(screenRegion()).getByRole('group', { name })

async function openScreen(setupResult: ReturnType<typeof setup>) {
  await setupResult.user.click(await mergeButton())
  await screen.findByRole('region', { name: 'Resolve conflicts' })
}

describe('ConflictScreen', () => {
  it('T-5.54 opens inside the page when a merge returns conflicts, with no route change, and focuses its heading', async () => {
    const view = setup(conflicted(ASSIGNEE))
    const before = window.location.href

    await openScreen(view)

    const heading = within(screenRegion()).getByRole('heading', { name: 'Resolve conflicts' })
    expect(heading).toHaveFocus()
    expect(window.location.href).toBe(before)
    expect(screen.getByRole('region', { name: 'Drafts' })).toContainElement(screenRegion())
  })

  it('T-5.54 shows each conflicting field by name with the draft value and the current value as text', async () => {
    const view = setup(conflicted(ASSIGNEE, PRIORITY))

    await openScreen(view)

    expect(within(group('Assignee')).getByRole('radio', { name: 'My draft: Bob' })).toBeInTheDocument()
    expect(within(group('Assignee')).getByRole('radio', { name: 'Current request: on-call' })).toBeInTheDocument()
    expect(within(group('Priority')).getByRole('radio', { name: 'My draft: High' })).toBeInTheDocument()
    expect(within(group('Priority')).getByRole('radio', { name: 'Current request: Low' })).toBeInTheDocument()
  })

  it('T-5.55 has one fieldset per conflicting field with two radios, and no choice is made at first', async () => {
    const view = setup(conflicted(ASSIGNEE, PRIORITY))

    await openScreen(view)

    expect(within(screenRegion()).getAllByRole('group')).toHaveLength(2)
    for (const name of ['Assignee', 'Priority']) {
      const radios = within(group(name)).getAllByRole('radio')
      expect(radios).toHaveLength(2)
      for (const radio of radios) expect(radio).not.toBeChecked()
    }
  })

  it('T-5.55 keeps "Complete merge" disabled until every conflicting field has a choice', async () => {
    const view = setup(conflicted(ASSIGNEE, PRIORITY))
    await openScreen(view)
    expect(complete()).toBeDisabled()

    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))
    expect(complete()).toBeDisabled()

    await view.user.click(within(group('Priority')).getByRole('radio', { name: /^Current request/ }))
    expect(complete()).toBeEnabled()
  })

  it('T-5.55 shows a null assignee as "Unassigned", and a status and a title by their labels', async () => {
    const view = setup(
      conflicted(
        { field: 'assignee', mine: null, theirs: 'Bob' },
        { field: 'status', mine: 'in_progress', theirs: 'done' },
        { field: 'title', mine: 'Fix sign in', theirs: 'Fix login page' },
      ),
    )

    await openScreen(view)

    expect(within(group('Assignee')).getByRole('radio', { name: 'My draft: Unassigned' })).toBeInTheDocument()
    expect(within(group('Status')).getByRole('radio', { name: 'My draft: In progress' })).toBeInTheDocument()
    expect(within(group('Status')).getByRole('radio', { name: 'Current request: Done' })).toBeInTheDocument()
    expect(within(group('Title')).getByRole('radio', { name: 'My draft: Fix sign in' })).toBeInTheDocument()
    expect(within(group('Title')).getByRole('radio', { name: 'Current request: Fix login page' })).toBeInTheDocument()
  })

  it('T-5.55 shows "Unassigned" for a null assignee on the current side too', async () => {
    const view = setup(conflicted({ field: 'assignee', mine: 'Bob', theirs: null }))

    await openScreen(view)

    expect(within(group('Assignee')).getByRole('radio', { name: 'Current request: Unassigned' })).toBeInTheDocument()
  })

  it('T-5.56 sends mine or theirs for each field, closes the screen, and keeps the reference out of the list', async () => {
    const view = setup(conflicted(ASSIGNEE, PRIORITY), merged(created(2, REQUEST_A, 'Fix login')))
    await openScreen(view)

    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))
    await view.user.click(within(group('Priority')).getByRole('radio', { name: /^Current request/ }))
    await view.user.click(complete())

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument())
    expect(view.draftClient.mergeDraft).toHaveBeenCalledTimes(2)
    expect(view.draftClient.mergeDraft).toHaveBeenLastCalledWith(draftId(1), {
      actor: 'Alice',
      resolutions: { assignee: 'mine', priority: 'theirs' },
    })
    expect(useUiStore.getState().drafts).toEqual([])
    expect(await screen.findByText('Draft merged.')).toBeInTheDocument()
  })

  it('T-5.56 moves focus to the Drafts heading when the screen closes after a merge, because the Merge control is gone', async () => {
    const view = setup(conflicted(ASSIGNEE), merged(null))
    await openScreen(view)

    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^Current request/ }))
    await view.user.click(complete())

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Drafts' })).toHaveFocus())
  })

  it('T-5.56 disables Complete merge and Cancel while the call is pending, and sends one call for a double click', async () => {
    const view = setup(conflicted(ASSIGNEE))
    await openScreen(view)
    const gate = deferred()
    // The screen is already open, so only the completing call is held back.
    view.draftClient.mergeDraft.mockImplementation(async () => {
      await gate.promise
      return merged(null)
    })
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))

    await view.user.dblClick(complete())

    expect(view.draftClient.mergeDraft).toHaveBeenCalledTimes(2)
    expect(complete()).toBeDisabled()
    // Leaving while a merge is in flight would not be leaving without merging.
    expect(within(screenRegion()).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    gate.release()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument())
  })

  it('T-5.57 shows the new list and clears the choices when history answers with new conflicts', async () => {
    const view = setup(conflicted(ASSIGNEE), conflicted({ field: 'assignee', mine: 'Bob', theirs: 'Carol' }, PRIORITY))
    await openScreen(view)
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))

    await view.user.click(complete())

    expect(await within(screenRegion()).findByRole('radio', { name: 'Current request: Carol' })).toBeInTheDocument()
    expect(within(screenRegion()).getAllByRole('group')).toHaveLength(2)
    for (const radio of within(screenRegion()).getAllByRole('radio')) expect(radio).not.toBeChecked()
    expect(complete()).toBeDisabled()
    expect(within(screenRegion()).queryByRole('radio', { name: 'Current request: on-call' })).not.toBeInTheDocument()
    expect(useUiStore.getState().drafts).toHaveLength(1)
    expect(screenRegion()).toBeInTheDocument()
  })

  it('T-5.57 moves focus to the heading of the new list, so focus is not left on a disabled button', async () => {
    const view = setup(conflicted(ASSIGNEE), conflicted(PRIORITY))
    await openScreen(view)
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))

    await view.user.click(complete())

    await waitFor(() => expect(within(screenRegion()).getByRole('heading', { name: 'Resolve conflicts' })).toHaveFocus())
  })

  it.each([
    ['a network error', new TrackerError({ kind: 'network', message: GENERIC_MESSAGE })],
    ['an invalid response', new TrackerError({ kind: 'invalid_response', message: GENERIC_MESSAGE })],
    ['a 409 that is not a conflict list', new TrackerError({ kind: 'api', status: 409, code: 'conflict', message: 'This draft is already merged.' })],
  ])('T-5.58 keeps the screen and the choices and shows the message in an alert after %s', async (_name, error) => {
    const view = setup(conflicted(ASSIGNEE, PRIORITY), error)
    await openScreen(view)
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))
    await view.user.click(within(group('Priority')).getByRole('radio', { name: /^Current request/ }))

    await view.user.click(complete())

    expect(await screen.findByRole('alert')).toHaveTextContent(error.message)
    expect(screenRegion()).toBeInTheDocument()
    expect(within(group('Assignee')).getByRole('radio', { name: /^My draft/ })).toBeChecked()
    expect(within(group('Priority')).getByRole('radio', { name: /^Current request/ })).toBeChecked()
    expect(complete()).toBeEnabled()
    expect(useUiStore.getState().drafts).toHaveLength(1)
  })

  it('T-5.59 closes on Cancel without calling history, returns focus to the Merge button, and a new merge opens it again with no choices', async () => {
    const view = setup(conflicted(ASSIGNEE))
    await openScreen(view)
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^My draft/ }))

    await view.user.click(within(screenRegion()).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument()
    expect(view.draftClient.mergeDraft).toHaveBeenCalledTimes(1)
    expect(useUiStore.getState().drafts).toHaveLength(1)
    const button = await mergeButton()
    expect(button).toBeEnabled()
    expect(button).toHaveFocus()

    await view.user.click(button)

    expect(await screen.findByRole('region', { name: 'Resolve conflicts' })).toBeInTheDocument()
    expect(view.draftClient.mergeDraft).toHaveBeenCalledTimes(2)
    expect(within(group('Assignee')).getByRole('radio', { name: /^My draft/ })).not.toBeChecked()
  })

  it('T-5.59 disables the Merge draft button while the screen is open, so the list cannot change under the user', async () => {
    const view = setup(conflicted(ASSIGNEE))

    await openScreen(view)

    expect(await mergeButton()).toBeDisabled()
  })

  it('T-5.60 shows values that look like HTML as text and creates no element from them', async () => {
    const mine = '<img src=x onerror=alert(1)>'
    const theirs = '<b>bold</b>'
    const view = setup(conflicted({ field: 'title', mine, theirs }))

    await openScreen(view)

    const region = screenRegion()
    expect(within(region).getByRole('radio', { name: `My draft: ${mine}` })).toBeInTheDocument()
    expect(within(region).getByRole('radio', { name: `Current request: ${theirs}` })).toBeInTheDocument()
    expect(region.querySelector('img')).toBeNull()
    expect(region.querySelector('b')).toBeNull()
  })

  it('T-5.61 keeps only draft references in useUiStore after a conflict and a choice', async () => {
    const view = setup(conflicted(ASSIGNEE))
    await openScreen(view)
    await view.user.click(within(group('Assignee')).getByRole('radio', { name: /^Current request/ }))

    const state = useUiStore.getState()

    expect(Object.keys(state).sort()).toEqual(
      ['addDraft', 'drafts', 'removeDraft', 'selectRequest', 'selectedRequestId', 'setViewingAs', 'viewingAs'].sort(),
    )
    expect(state.drafts).toEqual([{ draftId: draftId(1), requestId: REQUEST_A, branchEventId: eventId(1) }])
    const serialised = JSON.stringify(state)
    expect(serialised).not.toContain('on-call')
    expect(serialised).not.toContain('theirs')
    expect(serialised).not.toContain('mine')
  })
})
