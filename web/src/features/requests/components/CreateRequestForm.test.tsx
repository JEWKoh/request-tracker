import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { TrackerError } from '../api/TrackerClient'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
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
    const title = screen.getByLabelText('Title')

    await user.click(screen.getByRole('button', { name: 'Create request' }))
    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription('Title is required.')

    await user.click(title)
    await user.paste('a'.repeat(201))
    await user.click(screen.getByRole('button', { name: 'Create request' }))
    expect(title).toHaveAccessibleDescription('Title must be 200 characters or fewer.')

    expect(createSpy).not.toHaveBeenCalled()
  })

  it('T-1.65 calls the client with the title, priority normal and actor Alice, refetches the list and clears the form', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const createSpy = vi.spyOn(client, 'createRequest')
    const listSpy = vi.spyOn(client, 'listRequests')
    renderFormAndList(client)
    await screen.findByText('No requests yet.')

    await user.type(screen.getByLabelText('Title'), '  Fix login  ')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(createSpy).toHaveBeenCalledWith({ title: 'Fix login', priority: 'normal', actor: 'Alice' })
    expect(listSpy).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('Title')).toHaveValue('')
    expect(screen.getByLabelText('Priority')).toHaveValue('normal')
  })

  it('T-1.66 shows the error in role="alert" when the client throws api', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 429, code: 'rate_limited', message: 'Too many changes. Try again in a minute.' }),
    )
    renderFormAndList(client)

    await user.type(screen.getByLabelText('Title'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many changes. Try again in a minute.')
    expect(screen.getByLabelText('Title')).toHaveValue('Fix login')
  })

  it('T-1.67 shows the generic message, then calls listRequests again, when the client throws invalid_response', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const listSpy = vi.spyOn(client, 'listRequests')
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )
    renderFormAndList(client)
    await screen.findByText('No requests yet.')
    expect(listSpy).toHaveBeenCalledTimes(1)

    await user.type(screen.getByLabelText('Title'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2))
  })
})
