import { describe, expect, it } from 'vitest'
import { assigneeOptions } from '../components/options'
import { assigneeSelectOptions } from './assigneeSelectOptions'

const listed = assigneeOptions.map((option) => ({ value: option.value ?? '', label: option.label }))

describe('assigneeSelectOptions', () => {
  it('T-4a.12 adds no option for null or a listed name, and maps null to the value empty string', () => {
    expect(assigneeSelectOptions(null)).toEqual(listed)
    expect(assigneeSelectOptions('Bob')).toEqual(listed)
    expect(assigneeSelectOptions(null)[0]).toEqual({ value: '', label: 'Unassigned' })
  })

  it('T-4a.13 adds one extra option at the end for an assignee that is not in the list', () => {
    const options = assigneeSelectOptions('Zed')
    expect(options).toHaveLength(listed.length + 1)
    expect(options.slice(0, -1)).toEqual(listed)
    expect(options[options.length - 1]).toEqual({ value: 'Zed', label: 'Zed' })
  })
})
