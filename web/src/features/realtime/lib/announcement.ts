import type { Event } from '../../requests/api/schemas'

// The text a screen reader hears for an applied live event. It names the actor and never
// includes a title or any other text a user typed.
export function announcement(event: Event): string {
  switch (event.type) {
    case 'request.created':
      return `${event.actor} created a request.`
    case 'request.updated':
      return `${event.actor} updated a request.`
    case 'request.undone':
      return `${event.actor} undid a change.`
  }
}
