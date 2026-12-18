import type { Event } from '../domain/types.js'

// Read and write are separate, so code that only reads events cannot write them.
export interface EventReader {
  readAll(): readonly Event[]
}

export interface EventWriter {
  append(event: Event): Promise<void>
}
