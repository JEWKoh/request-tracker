import type { Logger } from '../config/logger.js'
import type { DraftRecord } from '../domain/draft.js'
import type { DraftReader, DraftWriter } from './DraftStore.js'
import { draftRecordSchema } from './draftSchema.js'
import { type EventFiles, JsonlFile, nodeFiles } from './JsonlFile.js'

// The drafts file: one JSON object per line, appended and never edited, with the same repair rules as the event
// log. The records are also kept in memory, so reads do not touch the disk.
export class JsonlDraftStore implements DraftReader, DraftWriter {
  private constructor(private readonly file: JsonlFile<DraftRecord>) {}

  static async open(path: string, logger: Logger, files: EventFiles = nodeFiles): Promise<JsonlDraftStore> {
    const file = await JsonlFile.open<DraftRecord>(path, logger, files, { name: 'Drafts file', what: 'drafts file', parse: parseRecord })
    return new JsonlDraftStore(file)
  }

  readAll(): readonly DraftRecord[] {
    return this.file.readAll()
  }

  append(record: DraftRecord): Promise<void> {
    return this.file.append(record)
  }
}

function parseRecord(raw: string): DraftRecord | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const result = draftRecordSchema.safeParse(json)
  return result.success ? result.data : null
}
