import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { renderWithProviders } from '../testing/renderWithProviders'
import { CreateRequestForm } from './CreateRequestForm'
import { ViewingAsSelect } from './ViewingAsSelect'

describe('ViewingAsSelect', () => {
  it('T-1.87 offers only Alice and Bob, and a create after choosing Bob is sent with actor Bob', async () => {
    const user = userEvent.setup()
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    const createSpy = vi.spyOn(client, 'createRequest')
    renderWithProviders(
      <>
        <ViewingAsSelect />
        <CreateRequestForm />
      </>,
      client,
    )

    const select = screen.getByLabelText('Viewing as')
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Alice', 'Bob'])
    expect(select).toHaveValue('Alice')

    await user.selectOptions(select, 'Bob')
    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByLabelText('Viewing as')).toHaveValue('Bob')
    expect(createSpy).toHaveBeenCalledWith({ title: 'Fix login', priority: 'normal', actor: 'Bob' })
  })
})
