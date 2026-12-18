'use client'

import { useUiStore } from '../../../shared/hooks/useUiStore'
import { Select } from '../../../shared/ui/Select'

const actorOptions = [
  { value: 'Alice', label: 'Alice' },
  { value: 'Bob', label: 'Bob' },
]

export function ViewingAsSelect() {
  const viewingAs = useUiStore((state) => state.viewingAs)
  const setViewingAs = useUiStore((state) => state.setViewingAs)

  return (
    <Select
      label="Viewing as"
      options={actorOptions}
      value={viewingAs}
      onChange={(event) => setViewingAs(event.target.value === 'Bob' ? 'Bob' : 'Alice')}
    />
  )
}
