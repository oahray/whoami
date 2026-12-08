import { beforeEach, describe, expect, it } from 'vitest'
import { readCachedDatasets, writeCachedDatasets } from './datasetsCache'

describe('datasets cache', () => {
  beforeEach(() => localStorage.clear())

  it('starts empty', () => {
    expect(readCachedDatasets()).toEqual([])
  })

  it('round-trips the last list', () => {
    const rows = [{ id: 'bible', name: 'Bible (NWT)', is_default: true }]
    writeCachedDatasets(rows as never)
    expect(readCachedDatasets()).toEqual(rows)
  })

  it('ignores junk', () => {
    localStorage.setItem('whoami-datasets-cache', '{"nope":1}')
    expect(readCachedDatasets()).toEqual([])
    localStorage.setItem('whoami-datasets-cache', 'not json')
    expect(readCachedDatasets()).toEqual([])
  })
})
