import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'chokidar'
import { FsWatcher } from './watcher'

vi.mock('chokidar', () => ({ watch: vi.fn() }))

const start = vi.mocked(watch)

function fakeWatcher(close: () => Promise<void> = async () => undefined): ReturnType<typeof watch> {
  return { close: vi.fn(close), on: vi.fn() } as unknown as ReturnType<typeof watch>
}

function delayFirstClose(): () => void {
  let finish!: () => void
  const closing = new Promise<void>((resolve) => { finish = resolve })
  start.mockReturnValueOnce(fakeWatcher(() => closing))
  return finish
}

beforeEach(() => {
  start.mockReset().mockImplementation(() => fakeWatcher())
})

describe('workspace watching', () => {
  it('keeps the newest folder selected while a previous watcher is closing', async () => {
    const finishClosing = delayFirstClose()
    const watcher = new FsWatcher(() => undefined)
    await watcher.setWorkspace('C:/vaults/first')
    const slowSwitch = watcher.setWorkspace('C:/vaults/second')
    await watcher.setWorkspace('C:/vaults/latest')
    finishClosing()
    await slowSwitch
    expect(start.mock.calls.map(([path]) => path)).toEqual(['C:/vaults/first', 'C:/vaults/latest'])
  })

  it('does not reopen a watcher after the workspace was closed', async () => {
    const finishClosing = delayFirstClose()
    const watcher = new FsWatcher(() => undefined)
    await watcher.setWorkspace('C:/vaults/first')
    const slowSwitch = watcher.setWorkspace('C:/vaults/second')
    await watcher.setWorkspace(null)
    finishClosing()
    await slowSwitch
    expect(start).toHaveBeenCalledTimes(1)
  })
})
