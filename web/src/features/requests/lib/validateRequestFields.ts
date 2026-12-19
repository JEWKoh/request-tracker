import { TITLE_MAX_LENGTH } from '../api/schemas'

export const MESSAGES = {
  titleEmpty: 'Enter a title.',
  titleTooLong: (n: number) => `Title must be ${TITLE_MAX_LENGTH} characters or fewer. You have ${n}.`,
}

// Checks the fields of the request forms and returns the error message for each invalid field.
// The title is trimmed first, and its length is the JavaScript length of the trimmed text.
// This is a convenience for the user. The history service still validates everything.
export function validateRequestFields(values: { title: string }): { title?: string } {
  const length = values.title.trim().length
  if (length === 0) return { title: MESSAGES.titleEmpty }
  if (length > TITLE_MAX_LENGTH) return { title: MESSAGES.titleTooLong(length) }
  return {}
}

const COUNT_FROM_LENGTH = 160

// The character count text such as "161/200", shown once the trimmed title is longer than 160 characters.
export function titleCount(title: string): string | undefined {
  const length = title.trim().length
  return length > COUNT_FROM_LENGTH ? `${length}/${TITLE_MAX_LENGTH}` : undefined
}
