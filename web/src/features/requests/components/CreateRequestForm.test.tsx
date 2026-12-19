import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { TrackerError } from '../api/TrackerClient'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { deferred } from '../testing/gates'
import { renderWithProviders } from '../testing/renderWithProviders'
import { CreateRequestForm } from './CreateRequestForm'
import { RequestList } from './RequestList'

function makeClient() {
  return new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
}

function renderFormAndList(client: HttpClient) {
  return renderWithProviders(
    <>
      <CreateRequestForm />
      <RequestList />
    </>,
    client,
  )
}

describe('CreateRequestForm', () => {
  it('T-1.64 shows a field error linked to the title input, and makes no client call, for a blank title and for 201 characters', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const createSpy = vi.spyOn(client, 'createRequest')
    renderFormAndList(client)
    const title = screen.getByLabelText('Title (required)')

    await user.click(screen.getByRole('button', { name: 'Create request' }))
    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')

    await user.click(title)
    await user.paste('a'.repeat(201))
    await user.click(screen.getByRole('button', { name: 'Create request' }))
    expect(title).toHaveAccessibleDescription('Title must be 200 characters or fewer. You have 201. Up to 200 characters.')

    expect(createSpy).not.toHaveBeenCalled()
  })

  it('T-1.65 calls the client with the title, priority normal and actor Alice, refetches the list and clears the form', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const createSpy = vi.spyOn(client, 'createRequest')
    const listSpy = vi.spyOn(client, 'listRequests')
    renderFormAndList(client)
    await screen.findByText('No requests yet. Create the first one above.')

    await user.type(screen.getByLabelText('Title (required)'), '  Fix login  ')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(createSpy).toHaveBeenCalledWith({ title: 'Fix login', priority: 'normal', actor: 'Alice' })
    expect(listSpy).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('Title (required)')).toHaveValue('')
    expect(screen.getByLabelText('Priority')).toHaveValue('normal')
  })

  it('T-1.66 shows the error in role="alert" when the client throws api', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 429, code: 'rate_limited', message: 'Too many changes. Try again in a minute.' }),
    )
    renderFormAndList(client)

    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many changes. Try again in a minute.')
    expect(screen.getByLabelText('Title (required)')).toHaveValue('Fix login')
  })

  it('T-1.67 shows the generic message, then calls listRequests again, when the client throws invalid_response', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const listSpy = vi.spyOn(client, 'listRequests')
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )
    renderFormAndList(client)
    await screen.findByText('No requests yet. Create the first one above.')
    expect(listSpy).toHaveBeenCalledTimes(1)

    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2))
  })
})

describe('CreateRequestForm validation and fields', () => {
  const HINT = 'Up to 200 characters.'
  const PLACEHOLDER = 'Replace the broken office monitor'

  function setup() {
    const user = userEvent.setup()
    const client = makeClient()
    const createSpy = vi.spyOn(client, 'createRequest')
    renderFormAndList(client)
    const form = screen.getByRole('form', { name: 'New request' })
    return { user, client, createSpy, form }
  }

  it('F-4a.1 shows no error while I type a valid title and leave the field', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.type(title, 'Fix login')
    expect(title).not.toHaveAttribute('aria-invalid')
    await user.tab()

    expect(title).not.toHaveAttribute('aria-invalid')
    expect(title).toHaveAccessibleDescription(HINT)
    expect(screen.queryByText('Enter a title.')).not.toBeInTheDocument()
  })

  it('F-4a.2 shows "Enter a title." and marks the field invalid when I leave an empty title', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.type(title, 'a{Backspace}')
    expect(title).not.toHaveAttribute('aria-invalid')
    await user.tab()

    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription(`Enter a title. ${HINT}`)
  })

  it('F-4a.3 shows "Enter a title.", focuses the title and creates nothing when I submit an untouched empty form', async () => {
    const { user, createSpy } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(title).toHaveAccessibleDescription(`Enter a title. ${HINT}`)
    expect(title).toHaveFocus()
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('F-4a.4 treats three spaces like an empty title', async () => {
    const { user, createSpy } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.type(title, '   ')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(title).toHaveAccessibleDescription(`Enter a title. ${HINT}`)
    expect(title).toHaveFocus()
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('F-4a.5 shows the too-long message with the count of 201 after I leave the field, and clears it when I delete one character', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.click(title)
    await user.paste('a'.repeat(201))
    expect(title).not.toHaveAttribute('aria-invalid')
    await user.tab()
    expect(title).toHaveAccessibleDescription(`Title must be 200 characters or fewer. You have 201. ${HINT}`)

    await user.click(title)
    await user.keyboard('{Backspace}')
    expect(title).not.toHaveAttribute('aria-invalid')
    expect(title).toHaveAccessibleDescription(HINT)
  })

  it('F-4a.6 hides the character count at 160 characters and shows "161/200" at 161', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.click(title)
    await user.paste('a'.repeat(160))
    expect(screen.queryByText(/\/200$/)).not.toBeInTheDocument()

    await user.keyboard('a')
    expect(screen.getByText('161/200')).toBeInTheDocument()
  })

  it('F-4a.26 gives the title the visible label "Title (required)", the example placeholder and the hint as its description', () => {
    setup()
    const title = screen.getByLabelText('Title (required)')

    expect(title).toHaveAttribute('placeholder', PLACEHOLDER)
    expect(title).toHaveAccessibleDescription(HINT)
  })

  it('F-4a.11 has a title, a priority and a Create button, and no assignee control', () => {
    const { form } = setup()

    expect(within(form).getAllByRole('textbox')).toHaveLength(1)
    expect(within(form).getAllByRole('combobox')).toHaveLength(1)
    expect(within(form).getByRole('combobox')).toHaveAccessibleName('Priority')
    expect(within(form).getAllByRole('button')).toHaveLength(1)
    expect(within(form).getByRole('button')).toHaveAccessibleName('Create request')
    expect(within(form).queryByLabelText(/assignee/i)).not.toBeInTheDocument()
  })

  it('T-4a.17 finds the input by label, with the placeholder and no maxLength, and describes it by the error, then the hint', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    expect(title).toHaveAttribute('placeholder', PLACEHOLDER)
    expect(title).not.toHaveAttribute('maxlength')
    expect(title).toHaveAccessibleDescription(HINT)

    await user.click(screen.getByRole('button', { name: 'Create request' }))
    expect(title).toHaveAccessibleDescription(`Enter a title. ${HINT}`)
  })

  it('T-4a.18 has a Priority select that defaults to Normal, and no control labelled Assignee', () => {
    const { form } = setup()

    expect(within(form).getByRole('combobox', { name: 'Priority' })).toHaveValue('normal')
    expect(screen.queryByLabelText('Assignee')).not.toBeInTheDocument()
  })

  it('T-4a.19 makes no client call, shows the error, sets aria-invalid and focuses the title when the title is empty', async () => {
    const { user, createSpy, form } = setup()
    const title = within(form).getByRole('textbox')

    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(createSpy).not.toHaveBeenCalled()
    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription(/^Enter a title\./)
    expect(title).toHaveFocus()
  })

  it('T-4a.20 hides the count at 160 characters, shows 161/200 at 161, and keeps it out of a live region', async () => {
    const { user } = setup()
    const title = screen.getByLabelText('Title (required)')

    await user.click(title)
    await user.paste('a'.repeat(160))
    expect(screen.queryByText('160/200')).not.toBeInTheDocument()

    await user.keyboard('a')
    const count = screen.getByText('161/200')
    expect(count.closest('[aria-live]')).toBeNull()
    expect(count.closest('[role]')).toBeNull()
    expect(title).not.toHaveAccessibleDescription(expect.stringContaining('161/200'))
  })

  it('T-4a.21 sends the trimmed title, the chosen priority and the actor, and no assignee', async () => {
    const { user, createSpy, form } = setup()

    await user.type(within(form).getByRole('textbox'), '  Fix login  ')
    await user.selectOptions(within(form).getByRole('combobox'), 'high')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
    expect(createSpy.mock.calls[0][0]).toStrictEqual({ title: 'Fix login', priority: 'high', actor: 'Alice' })
  })

  it('T-4a.25 keeps the form as it is and shows the generic error when the create is rejected', async () => {
    const { user, client, form } = setup()
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )

    await user.type(within(form).getByRole('textbox'), 'Fix login')
    await user.selectOptions(within(form).getByRole('combobox'), 'high')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(within(form).getByRole('textbox')).toHaveValue('Fix login')
    expect(within(form).getByRole('combobox')).toHaveValue('high')
  })
})

describe('CreateRequestForm after a successful create', () => {
  function setup() {
    const user = userEvent.setup()
    const client = makeClient()
    renderFormAndList(client)
    const form = screen.getByRole('form', { name: 'New request' })
    const title = screen.getByLabelText('Title (required)')
    const message = () => form.querySelector('[aria-live="polite"]')
    const create = () => user.click(screen.getByRole('button', { name: 'Create request' }))
    return { user, client, form, title, message, create }
  }

  it('F-4a.7 adds the request as Unassigned, empties the form, focuses the title and announces "Request created."', async () => {
    const { user, title, create } = setup()

    await user.type(title, 'Fix login')
    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await create()

    const item = await screen.findByRole('listitem')
    expect(within(item).getByText('Fix login')).toBeInTheDocument()
    expect(within(item).getByText('High')).toBeInTheDocument()
    expect(within(item).getByText('Unassigned')).toBeInTheDocument()
    expect(title).toHaveValue('')
    await waitFor(() => expect(title).toHaveFocus())
    expect(screen.getByText('Request created.')).toHaveAttribute('aria-live', 'polite')
  })

  it('F-4a.8 keeps "Request created." until I type in the title, and shows it again after the next successful create', async () => {
    const { user, title, message, create } = setup()
    await user.type(title, 'Fix login')
    await create()
    expect(await screen.findByText('Request created.')).toBeInTheDocument()

    await user.type(title, 'A')
    expect(screen.queryByText('Request created.')).not.toBeInTheDocument()
    expect(message()).toHaveTextContent('')

    await user.type(title, 'dd export')
    await create()
    expect(await screen.findByText('Request created.')).toBeInTheDocument()
  })

  it('T-4a.22 clears the title, resets the priority to Normal, clears the errors and focuses the title after success', async () => {
    const { user, title, create } = setup()

    await user.type(title, 'a{Backspace}')
    await user.tab()
    expect(title).toHaveAttribute('aria-invalid', 'true')
    await user.type(title, 'Fix login')
    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await create()

    await waitFor(() => expect(title).toHaveValue(''))
    expect(screen.getByLabelText('Priority')).toHaveValue('normal')
    expect(title).not.toHaveAttribute('aria-invalid')
    expect(title).toHaveAccessibleDescription('Up to 200 characters.')
    expect(title).toHaveFocus()
  })

  it('F-4a.27 shows no error on the create form when I click a request row after a create', async () => {
    const { user, title, create } = setup()

    await user.type(title, 'Fix login')
    await create()
    await waitFor(() => expect(title).toHaveFocus())

    await user.click(await screen.findByRole('button', { name: /Fix login/ }))

    expect(title).not.toHaveFocus()
    expect(title).not.toHaveAttribute('aria-invalid')
    expect(title).toHaveAccessibleDescription('Up to 200 characters.')
    expect(screen.queryByText('Enter a title.')).not.toBeInTheDocument()
  })

  it('T-4a.23 has a polite live region without a role before the create, empty until the response, then holding "Request created."', async () => {
    const { user, client, title, message, create } = setup()
    const gate = deferred()
    const realCreate = client.createRequest.bind(client)
    vi.spyOn(client, 'createRequest').mockImplementation(async (...args) => {
      await gate.promise
      return realCreate(...args)
    })
    expect(message()).toBeInTheDocument()
    expect(message()).not.toHaveAttribute('role')
    expect(message()).toHaveTextContent('')

    await user.type(title, 'Fix login')
    await create()
    expect(message()).toHaveTextContent('')
    expect(title).toHaveValue('Fix login')

    gate.release()
    await waitFor(() => expect(message()).toHaveTextContent('Request created.'))
  })

  it('T-4a.24 removes the message when the user types in the title, and when the user submits again', async () => {
    const { user, title, message, create } = setup()
    await user.type(title, 'Fix login')
    await create()
    await waitFor(() => expect(message()).toHaveTextContent('Request created.'))

    await user.type(title, 'x')
    expect(message()).toHaveTextContent('')

    await user.clear(title)
    await user.type(title, 'Add export')
    await create()
    await waitFor(() => expect(message()).toHaveTextContent('Request created.'))

    await create()
    expect(message()).toHaveTextContent('')
    expect(title).toHaveAccessibleDescription(/^Enter a title\./)
  })
})
