import type { PublicDataset } from '../types'

const DATASETS_CACHE_KEY = 'whoami-datasets-cache'

/** Last dataset list from the server, so setup screens can show local progress offline. */
export function readCachedDatasets(): PublicDataset[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(DATASETS_CACHE_KEY) ?? '[]') as unknown
    return Array.isArray(parsed)
      ? parsed.filter(
          (row): row is PublicDataset =>
            typeof row === 'object' && row !== null && typeof (row as PublicDataset).id === 'string'
        )
      : []
  } catch {
    return []
  }
}

export function writeCachedDatasets(rows: PublicDataset[]): void {
  try {
    localStorage.setItem(DATASETS_CACHE_KEY, JSON.stringify(rows))
  } catch {
    /* storage full or unavailable */
  }
}
