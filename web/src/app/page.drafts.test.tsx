import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpClient } from '../features/requests'
import { created, createEngine, deferred, fakeHistoryFetch, REQUEST_A, updated } from '../features/requests/testing'
import { conflicted, fakeDraftClient, merged, renderWithDrafts } from '../features/history/testing'
import { Providers } from './providers'
import Page from './page'

afterEach(() => {
  vi.unstubAllEnvs()
  localStorage.clear()
})

// A request that Alice created and Bob then set to high priority, with Fix login selected.
function setup(...mergeResponses: Parameters<typeof fakeDraftClient>) {
  const engine = createEngine({
    events: [created(1, REQUEST_A, 'Fix login', 'Alice'), updated(2, REQUEST_A, { priority: 'high' }, 'Bob')],
  })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  const draftClient = fakeDraftClient(...mergeResponses)
  const view = renderWithDrafts(<Page />, client, draftClient)
  return { engine, client, draftClient, user: userEvent.setup(), ...view }
}

const requestList = () => within(screen.getByRole('region', { name: 'Requests' }))
const history = () => within(screen.getByRole('region', { name: 'History' }))
const drafts = () => within(screen.getByRole('region', { name: 'Drafts' }))

async function selectRequest(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Fix login/ }))
  await screen.findByRole('region', { name: 'Drafts' })
}

async function createDraftFromFirstEvent(user: ReturnType<typeof userEvent.setup>) {
  await user.click((await history().findAllByRole('button', { name: /^Create draft/ }))[0])
  await drafts().findByRole('button', { name: /^Merge draft/ })
}

describe('Page drafts', () => {
  it('F-5.10 announces "Draft created." and lists the draft with "Merge draft" after "Create draft" is pressed on an event', async () => {
    const { user } = setup()
    await selectRequest(user)
    expect(drafts().queryByRole('button', { name: /^Merge draft/ })).not.toBeInTheDocument()

    await user.click((await history().findAllByRole('button', { name: /^Create draft/ }))[0])

    await waitFor(() => expect(history().getByRole('status')).toHaveTextContent('Draft created.'))
    expect(await drafts().findByRole('button', { name: /^Merge draft/ })).toBeInTheDocument()
  })

  it('F-5.11 announces "Draft merged." and shows the merged values when a draft with no conflicting field is merged', async () => {
    const user = userEvent.setup()
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login', 'Alice')] })
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const draftClient = fakeDraftClient()
    draftClient.mergeDraft.mockImplementation(async () => {
      const outcome = engine.update(REQUEST_A, { actor: 'Alice', changes: { status: 'in_progress' } })
      if (!outcome.ok) throw new Error('the fake merge could not update')
      return merged(outcome.value)
    })
    renderWithDrafts(<Page />, client, draftClient)
    await selectRequest(user)
    await createDraftFromFirstEvent(user)
    expect(requestList().getByText('Open')).toBeInTheDocument()

    await user.click(await drafts().findByRole('button', { name: /^Merge draft/ }))

    await waitFor(() => expect(drafts().getByRole('status')).toHaveTextContent('Draft merged.'))
    expect(requestList().getByText('In progress')).toBeInTheDocument()
    expect(history().getAllByRole('listitem')).toHaveLength(2)
  })

  it('F-5.12 shows "Resolve conflicts" with the field, "My draft" and "Current request" values, and "Complete merge" disabled', async () => {
    const { user } = setup(conflicted({ field: 'assignee', mine: 'Bob', theirs: 'on-call' }))
    await selectRequest(user)
    await createDraftFromFirstEvent(user)

    await user.click(await drafts().findByRole('button', { name: /^Merge draft/ }))

    const screenRegion = await screen.findByRole('region', { name: 'Resolve conflicts' })
    const field = within(screenRegion).getByRole('group', { name: 'Assignee' })
    expect(within(field).getByRole('radio', { name: 'My draft: Bob' })).toBeInTheDocument()
    expect(within(field).getByRole('radio', { name: 'Current request: on-call' })).toBeInTheDocument()
    expect(within(screenRegion).getByRole('button', { name: 'Complete merge' })).toBeDisabled()
  })

  it('F-5.13 closes the screen and shows my value after I choose "My draft" and press "Complete merge"', async () => {
    const user = userEvent.setup()
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login', 'Alice'), updated(2, REQUEST_A, { assignee: 'on-call' }, 'workflow')] })
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const draftClient = fakeDraftClient(conflicted({ field: 'assignee', mine: 'Bob', theirs: 'on-call' }))
    renderWithDrafts(<Page />, client, draftClient)
    await selectRequest(user)
    await createDraftFromFirstEvent(user)
    await user.click(await drafts().findByRole('button', { name: /^Merge draft/ }))
    const screenRegion = await screen.findByRole('region', { name: 'Resolve conflicts' })
    expect(requestList().getByText('on-call')).toBeInTheDocument()
    draftClient.mergeDraft.mockImplementation(async () => {
      const outcome = engine.update(REQUEST_A, { actor: 'Alice', changes: { assignee: 'Bob' } })
      if (!outcome.ok) throw new Error('the fake merge could not update')
      return merged(outcome.value)
    })

    await user.click(within(screenRegion).getByRole('radio', { name: 'My draft: Bob' }))
    await user.click(within(screenRegion).getByRole('button', { name: 'Complete merge' }))

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument())
    expect(draftClient.mergeDraft).toHaveBeenLastCalledWith(expect.any(String), { actor: 'Alice', resolutions: { assignee: 'mine' } })
    expect(await requestList().findByText('Bob')).toBeInTheDocument()
    expect(requestList().queryByText('on-call')).not.toBeInTheDocument()
  })

  it('F-5.14 closes the screen on "Cancel" and changes nothing, and I can merge again', async () => {
    const { user, draftClient } = setup(conflicted({ field: 'assignee', mine: 'Bob', theirs: 'on-call' }))
    await selectRequest(user)
    await createDraftFromFirstEvent(user)
    await user.click(await drafts().findByRole('button', { name: /^Merge draft/ }))
    const screenRegion = await screen.findByRole('region', { name: 'Resolve conflicts' })

    await user.click(within(screenRegion).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('region', { name: 'Resolve conflicts' })).not.toBeInTheDocument()
    expect(draftClient.mergeDraft).toHaveBeenCalledTimes(1)
    expect(history().getAllByRole('listitem')).toHaveLength(2)
    const again = await drafts().findByRole('button', { name: /^Merge draft/ })
    expect(again).toBeEnabled()
    await user.click(again)
    expect(await screen.findByRole('region', { name: 'Resolve conflicts' })).toBeInTheDocument()
  })

  it('F-5.15 shows the old values, and a disabled "Merge draft", until history answers', async () => {
    const user = userEvent.setup()
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login', 'Alice')] })
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const gate = deferred()
    const draftClient = fakeDraftClient()
    draftClient.mergeDraft.mockImplementation(async () => {
      await gate.promise
      const outcome = engine.update(REQUEST_A, { actor: 'Alice', changes: { priority: 'low' } })
      if (!outcome.ok) throw new Error('the fake merge could not update')
      return merged(outcome.value)
    })
    renderWithDrafts(<Page />, client, draftClient)
    await selectRequest(user)
    await createDraftFromFirstEvent(user)
    const button = await drafts().findByRole('button', { name: /^Merge draft/ })

    await user.click(button)

    expect(button).toBeDisabled()
    expect(requestList().getByText('Normal')).toBeInTheDocument()
    expect(requestList().queryByText('Low')).not.toBeInTheDocument()
    gate.release()
    expect(await requestList().findByText('Low')).toBeInTheDocument()
    expect(drafts().queryByRole('button', { name: /^Merge draft/ })).not.toBeInTheDocument()
  })

  it('F-5.16 shows no "Create draft" and no Drafts section in demo mode', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    const user = userEvent.setup()
    render(
      <Providers>
        <Page />
      </Providers>,
    )
    await user.type(await screen.findByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    await user.click(await screen.findByRole('button', { name: /Fix login/ }))

    expect(await screen.findByRole('region', { name: 'History' })).toBeInTheDocument()
    expect(await within(screen.getByRole('region', { name: 'History' })).findAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Create draft/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Drafts' })).not.toBeInTheDocument()
  })
})
