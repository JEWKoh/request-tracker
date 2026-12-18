import { WebSocket } from 'ws'

// What the broadcaster needs from a connected client. A ws WebSocket fits it.
export type BroadcastClient = {
  readonly readyState: number
  send(data: string): void
}

export interface Broadcaster {
  add(client: BroadcastClient): void
  broadcast(json: string): void
}

// Holds the open clients. Nothing is stored and nothing is replayed to a new client.
export class SetBroadcaster implements Broadcaster {
  private readonly clients = new Set<BroadcastClient>()

  add(client: BroadcastClient): void {
    this.clients.add(client)
  }

  broadcast(json: string): void {
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(json)
    }
  }
}
