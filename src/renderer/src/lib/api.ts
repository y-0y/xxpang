import type {
  BridgeApi,
  EventChannel,
  EventMap,
  InvokeChannel,
  InvokeMap,
  SendChannel,
  SendMap
} from '../../../shared/ipc'

declare global {
  interface Window {
    api: BridgeApi
  }
}

/** An IPC failure with the original error code (ENOENT, EEXIST, ...). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'ENOENT'
}

export async function call<C extends InvokeChannel>(
  channel: C,
  ...args: InvokeMap[C]['args']
): Promise<InvokeMap[C]['result']> {
  const result = await window.api.invoke(channel, ...args)
  if (result.ok) return result.value
  throw new ApiError(result.error.code, result.error.message)
}

export function send<C extends SendChannel>(channel: C, payload: SendMap[C]): void {
  window.api.send(channel, payload)
}

export function listen<C extends EventChannel>(channel: C, listener: (payload: EventMap[C]) => void): () => void {
  return window.api.on(channel, listener)
}

export function pathForFile(file: File): string {
  return window.api.pathForFile(file)
}
