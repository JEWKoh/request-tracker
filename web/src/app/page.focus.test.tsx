import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpClient, TrackerError } from '../features/requests'
import { created, createEngine, deferred, fakeHistoryFetch, hangRefetches, REQUEST_A, updated } from '../features/requests/testing'
import { conflicted, fakeDraftClient, renderWithDrafts } from '../features/history/testing'
import Page from './page'

afterEach(() => {
  localStorage.clear()
})

const REJECTION = new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' })

// history rejects the save after the optimistic values were shown, as it does over a network.
function rejectAfterOptimisticRender(client: HttpClient) {
  const gate = deferred()
  vi.spyOn(client, 'updateRequest').mockImplementation(async () => {
    await gate.promise
    throw REJECTION
  })
  return gate
}

function setup(draftClient = fakeDraftClient(), { hangList = true } = {}) {
  const engine = createEngine({
    events: [created(1, REQUEST_A, 'Fix login', 'Alice'), updated(2, REQUEST_A, { priority: 'high' }, 'Bob')],
  })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  if (hangList) hangRefetches(client)
  const view = renderWithDrafts(<Page />, client, draftClient)
  return { engine, client, draftClient, user: userEvent.setup(), ...view }
}

async function selectRequest(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Fix login/ }))
  return screen.findByRole('form', { name: 'Edit request' })
}

// A browser takes the focus away from a button that becomes disabled. jsdom does not, so this
// observer does the same, and the tests see what a user sees.
function blurWhenDisabled() {
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target
      if (target instanceof HTMLButtonElement && target.disabled && document.activeElement === target) target.blur()
    }
  })
  observer.observe(document.body, { attributes: true, attributeFilter: ['disabled'], subtree: true })
  return observer
}

describe('Page focus', () => {
  it('F-6.11 T-6.45 keeps the typed values, and the same form and fields, when history rejects the save', async () => {
    const { user, client } = setup()
    const gate = rejectAfterOptimisticRender(client)
    const form = await selectRequest(user)
    const title = within(form).getByLabelText('Title (required)')
    const priority = within(form).getByLabelText('Priority')
    const assignee = within(form).getByRole('combobox', { name: 'Assignee' })

    await user.type(title, ' now')
    await user.selectOptions(priority, 'Low')
    await user.selectOptions(assignee, 'Bob')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await within(screen.getByRole('region', { name: 'Requests' })).findByText('Low')
    gate.release()

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
    expect(screen.getByRole('form', { name: 'Edit request' })).toBe(form)
    expect(within(form).getByLabelText('Title (required)')).toBe(title)
    expect(title).toHaveValue('Fix login now')
    expect(priority).toHaveValue('low')
    expect(assignee).toHaveValue('Bob')
  })

  it('F-6.11 T-6.46 leaves the focus on the title when the save is rejected', async () => {
    const { user, client } = setup()
    const gate = rejectAfterOptimisticRender(client)
    const form = await selectRequest(user)
    const title = within(form).getByLabelText('Title (required)')

    await user.type(title, '!{Enter}')
    await screen.findByText('Fix login!')
    gate.release()

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
    expect(title).toHaveFocus()
  })

  type User = ReturnType<typeof userEvent.setup>
  type Arranged = { button: HTMLElement; calls: () => number; gate: ReturnType<typeof deferred> }
  const CONFLICT = conflicted({ field: 'assignee', mine: 'Bob', theirs: 'on-call' })
  const history = () => within(screen.getByRole('region', { name: 'History' }))
  const drafts = () => within(screen.getByRole('region', { name: 'Drafts' }))

  async function openMerge(user: User, draftClient: ReturnType<typeof fakeDraftClient>) {
    await selectRequest(user)
    await user.click((await history().findAllByRole('button', { name: /^Create draft/ }))[0])
    return drafts().findByRole('button', { name: /^Merge draft/ })
  }

  // Every button that is disabled while its call is pending, pressed with the keyboard.
  const pendingButtons: Array<[string, (user: User) => Promise<Arranged>]> = [
    [
      'Create request',
      async (user) => {
        const { client } = setup(undefined, { hangList: false })
        const gate = deferred()
        // A created request moves the focus to the title on its own (Part 1), so this one is rejected.
        const spy = vi.spyOn(client, 'createRequest').mockImplementation(async () => {
          await gate.promise
          throw REJECTION
        })
        await user.type(await screen.findByLabelText('Title (required)', { selector: 'input' }), 'New one')
        return { button: screen.getByRole('button', { name: 'Create request' }), calls: () => spy.mock.calls.length, gate }
      },
    ],
    [
      'Undo last change',
      async (user) => {
        const { client } = setup(undefined, { hangList: false })
        const gate = deferred()
        const spy = vi.spyOn(client, 'undo').mockImplementation(async () => {
          await gate.promise
          throw REJECTION
        })
        await selectRequest(user)
        const button = screen.getByRole('button', { name: 'Undo last change' })
        await waitFor(() => expect(button).toBeEnabled())
        return { button, calls: () => spy.mock.calls.length, gate }
      },
    ],
    [
      'Create draft',
      async (user) => {
        const { draftClient } = setup()
        const gate = deferred()
        const realCreate = draftClient.createDraft.getMockImplementation()!
        draftClient.createDraft.mockImplementation(async (...args) => {
          await gate.promise
          return realCreate(...args)
        })
        await selectRequest(user)
        const button = (await history().findAllByRole('button', { name: /^Create draft/ }))[0]
        return { button, calls: () => draftClient.createDraft.mock.calls.length, gate }
      },
    ],
    [
      'Merge draft',
      async (user) => {
        const draftClient = fakeDraftClient(new Error('boom'))
        setup(draftClient)
        const gate = deferred()
        draftClient.mergeDraft.mockImplementation(async () => {
          await gate.promise
          throw new Error('boom')
        })
        const button = await openMerge(user, draftClient)
        return { button, calls: () => draftClient.mergeDraft.mock.calls.length, gate }
      },
    ],
    [
      'Complete merge',
      async (user) => {
        const draftClient = fakeDraftClient(CONFLICT)
        setup(draftClient)
        const merge = await openMerge(user, draftClient)
        await user.click(merge)
        const conflictScreen = await screen.findByRole('region', { name: 'Resolve conflicts' })
        const gate = deferred()
        draftClient.mergeDraft.mockImplementation(async () => {
          await gate.promise
          throw new Error('boom')
        })
        await user.click(within(conflictScreen).getByRole('radio', { name: 'My draft: Bob' }))
        const button = within(conflictScreen).getByRole('button', { name: 'Complete merge' })
        return { button, calls: () => draftClient.mergeDraft.mock.calls.length - 1, gate }
      },
    ],
  ]

  it.each(pendingButtons)('F-6.12 T-6.47 %s is disabled while pending, keeps its name, and has the focus again after', async (_name, arrange) => {
    const observer = blurWhenDisabled()
    const user = userEvent.setup()
    const { button, calls, gate } = await arrange(user)
    const name = button.getAttribute('aria-label') ?? button.textContent ?? ''
    act(() => button.focus())

    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toBeDisabled())
    expect(button).toHaveAccessibleName(name)
    await user.keyboard('{Enter}')
    expect(calls()).toBe(1)

    gate.release()

    await waitFor(() => expect(button).toBeEnabled())
    await waitFor(() => expect(button).toHaveFocus())
    observer.disconnect()
  })

  it('F-6.12 T-6.47 does not take the focus back when the user moved it while the call was pending', async () => {
    const observer = blurWhenDisabled()
    const user = userEvent.setup()
    const { button, gate } = await pendingButtons[1][1](user)
    const title = within(screen.getByRole('form', { name: 'Edit request' })).getByLabelText('Title (required)')
    act(() => button.focus())
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toBeDisabled())

    await user.click(title)
    gate.release()

    await waitFor(() => expect(button).toBeEnabled())
    expect(title).toHaveFocus()
    observer.disconnect()
  })
})
