import { assigneeOptions } from '../components/options'

// The options of the Assignee select. The select works with strings, so Unassigned (null) has the value ''.
// An assignee that is not in the list, such as one set through the API, is added as the last option,
// so that opening a request and saving it never changes its assignee.
export function assigneeSelectOptions(current: string | null): { value: string; label: string }[] {
  const options = assigneeOptions.map((option) => ({ value: option.value ?? '', label: option.label }))
  if (current !== null && !assigneeOptions.some((option) => option.value === current)) {
    options.push({ value: current, label: current })
  }
  return options
}
