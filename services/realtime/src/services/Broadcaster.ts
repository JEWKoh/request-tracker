import { WebSocket } from 'ws'

// What the broadcaster needs from a connected client. A ws WebSocket fits it.
export type BroadcastClient = {
  readonly readyState: number
  send(data: string, callback?: (error?: Error) => void): void
  terminate(): void
  ping(): void
}

export interface Broadcaster {
  add(client: BroadcastClient): void
  remove(client: BroadcastClient): void
  broadcast(json: string): void
  clients(): Iterable<BroadcastClient>
}

// Holds the open clients. Nothing is stored and nothing is replayed to a new client.
export class SetBroadcaster implements Broadcaster {
  private readonly clients_ = new Set<BroadcastClient>()

  add(client: BroadcastClient): void {
    this.clients_.add(client)
  }

  remove(client: BroadcastClient): void {
    this.clients_.delete(client)
  }

  clients(): Iterable<BroadcastClient> {
    return this.clients_
  }

  // One client that fails is dropped, and the others still get the message.
  broadcast(json: string): void {
    for (const client of [...this.clients_]) {
      if (client.readyState !== WebSocket.OPEN) continue
      try {
        client.send(json, (error) => {
          if (error) this.drop(client)
        })
      } catch {
        this.drop(client)
      }
    }
  }

  private drop(client: BroadcastClient): void {
    this.remove(client)
    client.terminate()
  }
}
