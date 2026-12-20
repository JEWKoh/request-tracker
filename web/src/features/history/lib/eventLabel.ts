import type { Event } from '../../requests'

// Names an event for a control that acts on it, such as "the change by Alice at 1/1/2026, 12:00:01 AM".
// The actor and the time tell the controls of a list apart for someone who cannot see the layout.
export function eventLabel(event: Pick<Event, 'actor' | 'at'>): string {
  return `the change by ${event.actor} at ${new Date(event.at).toLocaleString()}`
}
