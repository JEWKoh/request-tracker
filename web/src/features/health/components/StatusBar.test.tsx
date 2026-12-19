import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeHealthClient, renderWithHealth, unansweredHealthClient } from '../testing'
import { StatusBar } from './StatusBar'

const region = () => screen.getByRole('region', { name: 'Service status' })

describe('StatusBar', () => {
  it('T-4.22 shows each service up or down as text in the "Service status" region, in the order history, realtime, workflow', async () => {
    renderWithHealth(<StatusBar realtime="up" />, { history: fakeHealthClient(true), workflow: fakeHealthClient(false) })

    await within(region()).findByText('workflow: down')

    expect(within(region()).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['history: up', 'realtime: up', 'workflow: down'])
  })

  it('T-4.23 shows realtime: down when the live connection is down', async () => {
    renderWithHealth(<StatusBar realtime="down" />, { history: fakeHealthClient(true), workflow: fakeHealthClient(true) })

    expect(await within(region()).findByText('realtime: down')).toBeInTheDocument()
  })

  it('T-4.24 renders nothing when there are no health clients, as in demo mode', () => {
    const { container } = renderWithHealth(<StatusBar realtime="up" />, null)

    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('region', { name: 'Service status' })).not.toBeInTheDocument()
  })

  it('T-4.48 shows checking for every service while no answer has arrived', () => {
    renderWithHealth(<StatusBar realtime="checking" />, { history: unansweredHealthClient(), workflow: unansweredHealthClient() })

    expect(within(region()).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'history: checking',
      'realtime: checking',
      'workflow: checking',
    ])
  })
})
