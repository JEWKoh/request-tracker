import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEngine } from '../features/requests/api/engine/engine'
import { useUiStore } from '../shared/hooks/useUiStore'
import { stubViewport } from '../shared/testing/viewport'
import { DemoClient, DEMO_EVENTS_KEY } from '../features/requests/api/DemoClient'
import { HttpClient } from '../features/requests/api/HttpClient'
import { TrackerError } from '../features/requests/api/TrackerClient'
import { created, REQUEST_A, REQUEST_B, updated } from '../features/requests/testing/events'
import { fakeHistoryFetch } from '../features/requests/testing/fakeHistoryFetch'
import { deferred, hangRefetches } from '../features/requests/testing/gates'
import { renderWithProviders } from '../features/requests/testing/renderWithProviders'
import { storageThatFailsToSave, unavailableStorage } from '../features/requests/testing/storage'
import Page from './page'

describe('Page', () => {
  it('F-1.2 shows "No requests yet." when no requests exist', async () => {
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    renderWithProviders(<Page />, client)

    expect(await screen.findByText('No requests yet. Create the first one above.')).toBeInTheDocument()
  })

  it('F-1.3 shows each request with title, priority and status as text, and the assignee or "Unassigned"', async () => {
    const engine = createEngine({
      events: [
        created(1, REQUEST_A, 'Fix login'),
        updated(2, REQUEST_A, { priority: 'high', assignee: 'on-call' }),
        created(3, REQUEST_B, 'Add export'),
      ],
    })
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('Fix login')).toBeInTheDocument()
    expect(within(items[0]).getByText('High')).toBeInTheDocument()
    expect(within(items[0]).getByText('Open')).toBeInTheDocument()
    expect(within(items[0]).getByText('on-call')).toBeInTheDocument()
    expect(within(items[1]).getByText('Add export')).toBeInTheDocument()
    expect(within(items[1]).getByText('Normal')).toBeInTheDocument()
    expect(within(items[1]).getByText('Unassigned')).toBeInTheDocument()
  })

  it('F-1.4 shows "Something went wrong. Please try again." when history is unreachable', async () => {
    const unreachable = new HttpClient('http://history.test', async () => {
      throw new TypeError('Failed to fetch')
    })
    renderWithProviders(<Page />, unreachable)

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument()
  })

  it('F-1.5 shows a new request with priority "Normal" and status "Open" when created without choosing a priority', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())))
    await screen.findByText('No requests yet. Create the first one above.')

    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    const item = await screen.findByRole('listitem')
    expect(within(item).getByText('Fix login')).toBeInTheDocument()
    expect(within(item).getByText('Normal')).toBeInTheDocument()
    expect(within(item).getByText('Open')).toBeInTheDocument()
  })

  it('F-1.6 shows "Title is required." next to the title field and creates nothing for a blank title', async () => {
    const user = userEvent.setup()
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    const createSpy = vi.spyOn(client, 'createRequest')
    renderWithProviders(<Page />, client)
    await screen.findByText('No requests yet. Create the first one above.')

    await user.type(screen.getByLabelText('Title (required)'), '   ')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(screen.getByLabelText('Title (required)')).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')
    expect(createSpy).not.toHaveBeenCalled()
    expect(screen.getByText('No requests yet. Create the first one above.')).toBeInTheDocument()
  })

  it('F-1.7 shows an error message when history rejects the create', async () => {
    const user = userEvent.setup()
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' }),
    )
    renderWithProviders(<Page />, client)
    await screen.findByText('No requests yet. Create the first one above.')

    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
  })

  async function renderWithSelectedRequest(client: HttpClient) {
    const user = userEvent.setup()
    renderWithProviders(<Page />, client)
    await user.click(await screen.findByRole('button', { name: /Fix login/ }))
    const form = await screen.findByRole('form', { name: 'Edit request' })
    const list = within(screen.getByRole('region', { name: 'Requests' })).getByRole('list')
    return { user, form, list }
  }

  function clientWithOneRequest() {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
    return new HttpClient('http://history.test', fakeHistoryFetch(engine))
  }

  it('F-1.8 shows the new priority in the list before the server replies', async () => {
    const client = clientWithOneRequest()
    const gate = deferred()
    const realUpdate = client.updateRequest.bind(client)
    vi.spyOn(client, 'updateRequest').mockImplementation(async (...args) => {
      await gate.promise
      return realUpdate(...args)
    })
    const { user, form, list } = await renderWithSelectedRequest(client)

    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await within(list).findByText('High')).toBeInTheDocument()
    gate.release()
  })

  it('F-1.9 puts the previous priority back in the list and shows an error when history rejects the edit', async () => {
    const client = clientWithOneRequest()
    hangRefetches(client)
    vi.spyOn(client, 'updateRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' }),
    )
    const { user, form, list } = await renderWithSelectedRequest(client)

    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
    expect(within(list).getByText('Normal')).toBeInTheDocument()
    expect(within(list).queryByText('High')).not.toBeInTheDocument()
  })

  it('F-1.10 disables Save when nothing in the edit form has changed', async () => {
    const { form } = await renderWithSelectedRequest(clientWithOneRequest())

    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  function clientWithAssignee(assignee: string) {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { assignee })] })
    return new HttpClient('http://history.test', fakeHistoryFetch(engine))
  }

  it('F-4a.12 shows Bob in the list and the history after I choose Bob in Assignee and save', async () => {
    const { user, form, list } = await renderWithSelectedRequest(clientWithOneRequest())

    await user.selectOptions(within(form).getByRole('combobox', { name: 'Assignee' }), 'Bob')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await within(list).findByText('Bob')).toBeInTheDocument()
    const panel = screen.getByRole('region', { name: 'History' })
    expect(await within(panel).findByText(/assignee: Bob/)).toBeInTheDocument()
  })

  it('F-4a.13 lists the Assignee options as Unassigned, Alice, Bob, Carol, Dan, Erin and on-call, in that order', async () => {
    const { form } = await renderWithSelectedRequest(clientWithOneRequest())

    const options = within(within(form).getByRole('combobox', { name: 'Assignee' })).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['Unassigned', 'Alice', 'Bob', 'Carol', 'Dan', 'Erin', 'on-call'])
  })

  it('F-4a.14 shows an assignee outside the list as the last, selected option, and keeps it when only the priority is saved', async () => {
    const client = clientWithAssignee('Zed')
    const updateSpy = vi.spyOn(client, 'updateRequest')
    const { user, form, list } = await renderWithSelectedRequest(client)
    const assignee = within(form).getByRole('combobox', { name: 'Assignee' })

    const options = within(assignee).getAllByRole('option')
    expect(options[options.length - 1]).toHaveTextContent('Zed')
    expect(assignee).toHaveValue('Zed')

    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await within(list).findByText('High')).toBeInTheDocument()
    expect(updateSpy.mock.calls[0][1].changes).toStrictEqual({ priority: 'high' })
    expect(within(list).getByText('Zed')).toBeInTheDocument()
  })

  it('F-4a.15 shows "Enter a title.", focuses the title and sends nothing when I clear the title and save', async () => {
    const client = clientWithOneRequest()
    const updateSpy = vi.spyOn(client, 'updateRequest')
    const { user, form } = await renderWithSelectedRequest(client)
    const title = within(form).getByLabelText('Title (required)')

    await user.clear(title)
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(title).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')
    expect(title).toHaveFocus()
    expect(updateSpy).not.toHaveBeenCalled()
  })

  async function selectRequest(client: HttpClient, name: RegExp) {
    const user = userEvent.setup()
    renderWithProviders(<Page />, client)
    await user.click(await screen.findByRole('button', { name }))
    const undo = await screen.findByRole('button', { name: 'Undo last change' })
    const panel = await screen.findByRole('region', { name: 'History' })
    await within(panel).findAllByRole('listitem')
    return { user, undo, list: within(screen.getByRole('region', { name: 'Requests' })).getByRole('list') }
  }

  it('F-1.1 puts the previous priority back when Undo is clicked after a change to high', async () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })],
    })
    const { user, undo, list } = await selectRequest(new HttpClient('http://history.test', fakeHistoryFetch(engine)), /Fix login/)
    expect(within(list).getByText('High')).toBeInTheDocument()

    await user.click(undo)

    expect(await within(list).findByText('Normal')).toBeInTheDocument()
    expect(within(list).queryByText('High')).not.toBeInTheDocument()
  })

  it('F-1.26 shows the server title in the edit form, with Save disabled, after Undo reverses a saved title change', async () => {
    const { user, form, list } = await renderWithSelectedRequest(clientWithOneRequest())
    await user.clear(within(form).getByLabelText('Title (required)'))
    await user.type(within(form).getByLabelText('Title (required)'), 'Fix login now')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(list).findByText('Fix login now')).toBeInTheDocument()
    const undo = screen.getByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())

    await user.click(undo)

    expect(await within(list).findByText('Fix login')).toBeInTheDocument()
    const editForm = screen.getByRole('form', { name: 'Edit request' })
    await waitFor(() => expect(within(editForm).getByLabelText('Title (required)')).toHaveValue('Fix login'))
    expect(within(editForm).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('F-1.27 shows the final list values in the edit form, with Save disabled, when the history reply after Undo arrives before the list reply', async () => {
    const client = clientWithOneRequest()
    const { user, form, list } = await renderWithSelectedRequest(client)
    await user.clear(within(form).getByLabelText('Title (required)'))
    await user.type(within(form).getByLabelText('Title (required)'), 'Fix login now')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(list).findByText('Fix login now')).toBeInTheDocument()
    const undo = screen.getByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())
    // From here on, the list reply is held back until the test releases it.
    const gate = deferred()
    const realList = client.listRequests.bind(client)
    vi.spyOn(client, 'listRequests').mockImplementation(async () => {
      await gate.promise
      return realList()
    })

    await user.click(undo)
    const panel = screen.getByRole('region', { name: 'History' })
    expect(await within(panel).findByText(/undid a change/)).toBeInTheDocument()
    expect(within(list).getByText('Fix login now')).toBeInTheDocument()
    gate.release()

    expect(await within(list).findByText('Fix login')).toBeInTheDocument()
    const editForm = screen.getByRole('form', { name: 'Edit request' })
    await waitFor(() => expect(within(editForm).getByLabelText('Title (required)')).toHaveValue('Fix login'))
    expect(within(editForm).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('F-1.12 disables Undo for a request that has only been created', async () => {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
    const { undo } = await selectRequest(new HttpClient('http://history.test', fakeHistoryFetch(engine)), /Fix login/)

    expect(undo).toBeDisabled()
  })

  it('F-1.13 reverses two edits, most recent first, when Undo is clicked twice', async () => {
    const engine = createEngine({
      events: [
        created(1, REQUEST_A, 'Fix login'),
        updated(2, REQUEST_A, { priority: 'high' }),
        updated(3, REQUEST_A, { status: 'done' }),
      ],
    })
    const { user, undo, list } = await selectRequest(new HttpClient('http://history.test', fakeHistoryFetch(engine)), /Fix login/)

    await user.click(undo)
    await waitFor(() => expect(within(list).getByText('Open')).toBeInTheDocument())
    expect(within(list).getByText('High')).toBeInTheDocument()

    await user.click(undo)
    await waitFor(() => expect(within(list).getByText('Normal')).toBeInTheDocument())
    expect(within(list).getByText('Open')).toBeInTheDocument()
  })

  it('F-1.14 shows "There is nothing to undo." when another user already undid the last change', async () => {
    const engine = createEngine({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })],
    })
    const fetchFn = fakeHistoryFetch(engine)
    const { user, undo } = await selectRequest(new HttpClient('http://history.test', fetchFn), /Fix login/)
    // Another user's page undoes the change. This page has not refreshed.
    await new HttpClient('http://history.test', fetchFn).undo(REQUEST_A, { actor: 'Bob' })
    expect(undo).toBeEnabled()

    await user.click(undo)

    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing to undo.')
  })

  it('T-1.74 creates, selects, edits and undoes using only Tab, Enter and Space', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())))
    await screen.findByText('No requests yet. Create the first one above.')

    // Tabs forward until the element is focused, so each control must be reachable by keyboard.
    async function tabTo(find: () => HTMLElement) {
      const target = find()
      for (let presses = 0; presses < 30 && document.activeElement !== target; presses++) await user.tab()
      expect(target).toHaveFocus()
    }

    await tabTo(() => screen.getByLabelText('Title (required)'))
    await user.keyboard('Fix login')
    await tabTo(() => screen.getByRole('button', { name: 'Create request' }))
    await user.keyboard('{Enter}')

    const row = await screen.findByRole('button', { name: /Fix login/ })
    await tabTo(() => row)
    await user.keyboard(' ')
    expect(row).toHaveAttribute('aria-pressed', 'true')

    const form = await screen.findByRole('form', { name: 'Edit request' })
    await tabTo(() => within(form).getByLabelText('Title (required)'))
    await user.keyboard('{Control>}a{/Control}Fix login again')
    await tabTo(() => within(form).getByRole('button', { name: 'Save' }))
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('button', { name: /Fix login again/ })).toBeInTheDocument()

    const undo = screen.getByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())
    await tabTo(() => undo)
    await user.keyboard(' ')

    expect(await screen.findByRole('button', { name: /^Fix login(?! again)/ })).toBeInTheDocument()
  })

  it('F-1.15 shows an edit made after choosing Bob in the history panel as made by Bob', async () => {
    const client = clientWithOneRequest()
    const { user, form } = await renderWithSelectedRequest(client)

    await user.selectOptions(screen.getByLabelText('Viewing as'), 'Bob')
    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const panel = screen.getByRole('region', { name: 'History' })
    await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(2))
    const items = within(panel).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Alice')
    expect(items[1]).toHaveTextContent('Bob')
    expect(items[1]).toHaveTextContent('priority: High')
  })

  it('F-1.16 shows Alice in "Viewing as" again after a refresh, because nothing was saved', async () => {
    const user = userEvent.setup()
    const client = clientWithOneRequest()
    const first = renderWithProviders(<Page />, client)
    await user.selectOptions(await screen.findByLabelText('Viewing as'), 'Bob')
    expect(screen.getByLabelText('Viewing as')).toHaveValue('Bob')
    first.unmount()

    // A refresh starts the page again with a new store, and with nothing restored from storage.
    expect(localStorage).toHaveLength(0)
    expect(sessionStorage).toHaveLength(0)
    useUiStore.setState(useUiStore.getInitialState(), true)
    renderWithProviders(<Page />, client)

    expect(await screen.findByLabelText('Viewing as')).toHaveValue('Alice')
  })

  it('F-1.20 has a visible focus style that no rule removes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')

    expect(css).toMatch(/:focus-visible\s*{[^}]*outline:\s*3px solid/)
    expect(css).not.toMatch(/outline:\s*(none|0)\b/)
  })

  it('F-1.11 lists the events of a request created by Alice and edited by Bob, in order, when it is selected', async () => {
    const engine = createEngine({
      events: [
        created(1, REQUEST_A, 'Fix login', 'Alice'),
        updated(2, REQUEST_A, { priority: 'high' }, 'Bob'),
      ],
    })
    const user = userEvent.setup()
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))

    await user.click(await screen.findByRole('button', { name: /Fix login/ }))

    const panel = await screen.findByRole('region', { name: 'History' })
    const items = await within(panel).findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Alice')
    expect(items[0]).toHaveTextContent('created')
    expect(items[1]).toHaveTextContent('Bob')
    expect(items[1]).toHaveTextContent('priority: High')
    expect(items[1].querySelector('time')).toHaveAttribute('dateTime', '2026-01-01T00:00:02.000Z')
  })

  describe('layout and focus', () => {
    let restoreViewport: (() => void) | undefined

    afterEach(() => {
      restoreViewport?.()
      restoreViewport = undefined
    })

    function twoRequests() {
      const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')] })
      return new HttpClient('http://history.test', fakeHistoryFetch(engine))
    }

    it('F-4a.22 marks only the selected row as current, besides its colour', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Page />, twoRequests())

      await user.click(await screen.findByRole('button', { name: /Fix login/ }))

      expect(screen.getByRole('button', { name: /Fix login/ })).toHaveAttribute('aria-current', 'true')
      expect(screen.getByRole('button', { name: /Add export/ })).not.toHaveAttribute('aria-current')
      const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')
      expect(css).toMatch(/\.request-item\[aria-current='true'\]\s*{[^}]*box-shadow:\s*inset/)
    })

    it('F-4a.23 moves focus to the detail heading and scrolls it into view when I select a request on a narrow screen', async () => {
      const user = userEvent.setup()
      const viewport = stubViewport(767)
      restoreViewport = viewport.restore
      renderWithProviders(<Page />, twoRequests())

      await user.click(await screen.findByRole('button', { name: /Fix login/ }))

      const heading = await screen.findByRole('heading', { name: 'Edit request' })
      expect(heading).toHaveFocus()
      expect(viewport.scrollIntoView).toHaveBeenCalledTimes(1)
    })

    it('F-4a.24 keeps focus on the row when I select a request on a wide screen', async () => {
      const user = userEvent.setup()
      const viewport = stubViewport(768)
      restoreViewport = viewport.restore
      renderWithProviders(<Page />, twoRequests())

      const row = await screen.findByRole('button', { name: /Fix login/ })
      await user.click(row)

      await screen.findByRole('heading', { name: 'Edit request' })
      expect(row).toHaveFocus()
      expect(viewport.scrollIntoView).not.toHaveBeenCalled()
    })

    it('F-4a.25 keeps the header with the page title, Viewing as and the live-update announcements, and adds no element', async () => {
      const { container } = renderWithProviders(<Page />, twoRequests())
      await screen.findByRole('button', { name: /Fix login/ })

      const header = container.querySelector('header')
      expect(header).not.toBeNull()
      expect(within(header as HTMLElement).getByRole('heading', { level: 1, name: 'Request Tracker' })).toBeInTheDocument()
      expect(within(header as HTMLElement).getByLabelText('Viewing as')).toBeInTheDocument()
      const status = within(header as HTMLElement).getByRole('status')
      expect(status).toHaveAttribute('aria-live', 'polite')
      // The live region is empty until there is news. Every other child of the header has content.
      const emptyChildren = Array.from((header as HTMLElement).children).filter((child) => (child.textContent ?? '').trim() === '')
      expect(emptyChildren).toEqual([status])
    })

    it('T-4a.31 has only the title, Viewing as and the live region in the header, and the demo banner in demo mode, with no empty child', async () => {
      localStorage.clear()
      const http = renderWithProviders(<Page />, twoRequests())
      await screen.findByRole('button', { name: /Fix login/ })
      const httpChildren = Array.from((http.container.querySelector('header') as HTMLElement).children)

      expect(httpChildren.map((child) => child.tagName + '.' + child.className)).toEqual(['H1.', 'DIV.field', 'P.visually-hidden'])
      expect(httpChildren.slice(0, 2).every((child) => (child.textContent ?? '').trim() !== '')).toBe(true)
      http.unmount()

      const demo = renderWithProviders(<Page />, new DemoClient(localStorage))
      await screen.findByText('Demo mode: services are simulated in your browser')
      const demoChildren = Array.from((demo.container.querySelector('header') as HTMLElement).children)

      expect(demoChildren.map((child) => child.tagName + '.' + child.className)).toEqual([
        'H1.',
        'DIV.field',
        'DIV.demo-banner',
        'P.visually-hidden',
      ])
      expect(demoChildren.slice(0, 3).every((child) => (child.textContent ?? '').trim() !== '')).toBe(true)
    })

    it('T-4a.33 moves focus to the heading and scrolls on every click on a row when narrow, including the selected row', async () => {
      const user = userEvent.setup()
      const viewport = stubViewport(320)
      restoreViewport = viewport.restore
      renderWithProviders(<Page />, twoRequests())
      const row = await screen.findByRole('button', { name: /Fix login/ })

      await user.click(row)
      const heading = await screen.findByRole('heading', { name: 'Edit request' })
      expect(heading).toHaveFocus()
      await user.click(row)

      expect(heading).toHaveFocus()
      expect(viewport.scrollIntoView).toHaveBeenCalledTimes(2)
    })

    it('T-4a.34 leaves focus on the row and does not scroll on every click when wide', async () => {
      const user = userEvent.setup()
      const viewport = stubViewport(1280)
      restoreViewport = viewport.restore
      renderWithProviders(<Page />, twoRequests())
      const row = await screen.findByRole('button', { name: /Fix login/ })

      await user.click(row)
      await user.click(row)

      expect(row).toHaveFocus()
      expect(screen.getByRole('heading', { name: 'Edit request' })).not.toHaveFocus()
      expect(viewport.scrollIntoView).not.toHaveBeenCalled()
    })
  })

  describe('list states and hint', () => {
    const EMPTY_TEXT = 'No requests yet. Create the first one above.'
    const HINT = 'Select a request to edit it and see its history.'

    it('F-4a.18 shows the hint in the detail area while nothing is selected, and removes it when I select a request', async () => {
      const user = userEvent.setup()
      const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
      renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))
      const row = await screen.findByRole('button', { name: /Fix login/ })

      expect(screen.getByText(HINT)).toBeInTheDocument()

      await user.click(row)

      expect(await screen.findByRole('form', { name: 'Edit request' })).toBeInTheDocument()
      expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    })

    it('F-4a.19 says "No requests yet. Create the first one above." when there are no requests', async () => {
      renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())))

      expect(await screen.findByText(EMPTY_TEXT)).toBeInTheDocument()
    })

    it('F-4a.20 shows "Loading requests…" as a status message while the list loads', () => {
      const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
      vi.spyOn(client, 'listRequests').mockReturnValue(new Promise(() => {}))
      renderWithProviders(<Page />, client)

      expect(screen.getByText('Loading requests…')).toHaveAttribute('role', 'status')
    })

    it('F-4a.21 shows the generic error and Retry first, then the list after I press Retry once the service recovers', async () => {
      const user = userEvent.setup()
      const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
      const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
      vi.spyOn(client, 'listRequests').mockRejectedValueOnce(
        new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
      )
      renderWithProviders(<Page />, client)

      expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Retry' }))

      expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
      expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument()
    })

    it('T-4a.32 shows the hint in the detail area, outside the Requests list, even when the list is empty, and not once a request is selected', async () => {
      const user = userEvent.setup()
      const empty = renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())))
      await screen.findByText(EMPTY_TEXT)

      const hint = screen.getByText(HINT)
      expect(within(screen.getByRole('region', { name: 'Requests' })).queryByText(HINT)).not.toBeInTheDocument()
      expect(hint).toBeInTheDocument()
      empty.unmount()

      const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
      renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))
      await user.click(await screen.findByRole('button', { name: /Fix login/ }))

      await screen.findByRole('form', { name: 'Edit request' })
      expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    })
  })

  describe('in demo mode', () => {
    const BANNER = 'Demo mode: services are simulated in your browser'
    const NOT_SAVED = "Changes can't be saved in this browser and will be lost on refresh."

    beforeEach(() => {
      localStorage.clear()
    })

    async function createAndEdit(user: ReturnType<typeof userEvent.setup>) {
      await screen.findByText('No requests yet. Create the first one above.')
      await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
      await user.click(screen.getByRole('button', { name: 'Create request' }))
      await user.click(await screen.findByRole('button', { name: /Fix login/ }))
      const form = await screen.findByRole('form', { name: 'Edit request' })
      await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
      await user.click(within(form).getByRole('button', { name: 'Save' }))
      const list = within(screen.getByRole('region', { name: 'Requests' })).getByRole('list')
      expect(await within(list).findByText('High')).toBeInTheDocument()
      return list
    }

    it('F-1.17 shows "Demo mode: services are simulated in your browser" when the app uses the DemoClient', async () => {
      renderWithProviders(<Page />, new DemoClient(localStorage))

      expect(await screen.findByText(BANNER)).toBeInTheDocument()
    })

    it('F-1.18 shows the same requests and history after a refresh', async () => {
      const user = userEvent.setup()
      const first = renderWithProviders(<Page />, new DemoClient(localStorage))
      await createAndEdit(user)
      first.unmount()

      // A refresh starts the page again with a new client that reads the saved data.
      useUiStore.setState(useUiStore.getInitialState(), true)
      renderWithProviders(<Page />, new DemoClient(localStorage))

      await user.click(await screen.findByRole('button', { name: /Fix login/ }))
      const panel = await screen.findByRole('region', { name: 'History' })
      const items = await within(panel).findAllByRole('listitem')
      expect(items).toHaveLength(2)
      expect(items[0]).toHaveTextContent('created')
      expect(items[1]).toHaveTextContent('priority: High')
      const list = within(screen.getByRole('region', { name: 'Requests' })).getByRole('list')
      expect(within(list).getByText('High')).toBeInTheDocument()
    })

    it('F-1.19 shows "Saved demo data was invalid and has been reset" and an empty list when the saved data is invalid', async () => {
      localStorage.setItem(DEMO_EVENTS_KEY, '{"not":"events"}')

      renderWithProviders(<Page />, new DemoClient(localStorage))

      expect(await screen.findByText('No requests yet. Create the first one above.')).toBeInTheDocument()
      // The page also has the live updates status region, so there is more than one status.
      expect(screen.getAllByRole('status').map((region) => region.textContent)).toContainEqual(
        expect.stringContaining('Saved demo data was invalid and has been reset'),
      )
    })

    it('F-1.24 shows the changes and the "can\'t be saved" notice once when the browser refuses to save after loading', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Page />, new DemoClient(storageThatFailsToSave(localStorage)))

      await createAndEdit(user)

      expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1)
    })

    it('F-1.25 starts empty, shows both changes and shows the "can\'t be saved" notice once, after the first change, when storage is blocked from the start', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Page />, new DemoClient(unavailableStorage()))
      await screen.findByText('No requests yet. Create the first one above.')
      expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument()

      await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
      await user.click(screen.getByRole('button', { name: 'Create request' }))
      expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
      expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1)

      await user.type(screen.getByLabelText('Title (required)'), 'Add export')
      await user.click(screen.getByRole('button', { name: 'Create request' }))

      expect(await screen.findByRole('button', { name: /Add export/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Fix login/ })).toBeInTheDocument()
      expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1)
    })
  })
})
