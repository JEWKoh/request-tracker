import type { DraftRecord } from '../domain/draft.js'

// Read and write are separate, as for the event log.
export interface DraftReader {
  readAll(): readonly DraftRecord[]
}

export interface DraftWriter {
  append(record: DraftRecord): Promise<void>
}
