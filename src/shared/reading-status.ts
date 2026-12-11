export const READING_STATUSES = {
  unread: '未读',
  reading: '在读',
  done: '已读'
} as const

export type ReadingStatus = keyof typeof READING_STATUSES
export type ReadingStatusMap = Record<string, ReadingStatus>

export function isReadingStatus(value: unknown): value is ReadingStatus {
  return typeof value === 'string' && Object.hasOwn(READING_STATUSES, value)
}

export function readingStatusKey(path: string, windows: boolean): string {
  return windows ? path.replace(/\//g, '\\').toLowerCase() : path
}
