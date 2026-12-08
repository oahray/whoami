import { fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithPreferences } from '../test/renderWithPreferences'
import { loadSoloSession } from '../lib/soloSession'
import { applyMasteryOutcome } from '../lib/soloMastery'
import SoloSetup from './SoloSetup'

vi.mock('../hooks/useMaintenanceStatus', () => ({
  useMaintenanceStatus: () => ({
    status: { phase: 'none', endsAt: null, startsAt: null },
    loading: false
  })
}))

const downloadSoloDailyPng = vi.fn().mockResolvedValue(undefined)
vi.mock('../lib/exportSoloDailyPng', () => ({
  downloadSoloDailyPng: (...args: unknown[]) => downloadSoloDailyPng(...args),
  shareSoloDailyPng: vi.fn().mockResolvedValue(undefined)
}))

const downloadSoloBoardPng = vi.fn().mockResolvedValue(undefined)
vi.mock('../lib/exportSoloBoardPng', () => ({
  downloadSoloBoardPng: (...args: unknown[]) => downloadSoloBoardPng(...args),
  shareSoloBoardPng: vi.fn().mockResolvedValue(undefined)
}))

describe('SoloSetup', () => {
  beforeEach(() => {
    sessionStorage.clear()
    localStorage.clear()
    downloadSoloDailyPng.mockClear()
    downloadSoloBoardPng.mockClear()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = String(input)
      if (url.includes('/datasets')) {
        return { ok: true, json: async () => [{ id: 'ds-1', name: 'Bible', is_default: true, source: null, description: null }] } as Response
      }
      if (url.includes('/cards/eligibility')) {
        return { ok: true, json: async () => ({ modes: { any: 12, easy: 12, medium: 0, hard: 0, nightmare: 0 } }) } as Response
      }
      if (url.includes('/cards/daily-challenge')) {
        const entityIds = Array.from({ length: 10 }, (_, index) => `daily-${index}`)
        const cards = Object.fromEntries(
          entityIds.map((id) => [
            id,
            {
              entity: { id, name: id, type: 'character', aliases: [] },
              clues: [{ order: 1, text: `${id} clue`, citations: null }]
            }
          ])
        )
        return {
          ok: true,
          json: async () => ({
            challengeId: '2026-10-02-v1',
            challengeVersion: 1,
            dateKey: '2026-10-02',
            datasetId: 'ds-1',
            datasetName: 'Bible',
            difficulty: 'any',
            entityType: 'all',
            roundDurationMs: 30_000,
            clueRevealIntervalMs: 5_000,
            entityIds,
            cards,
            scoringVersion: 1,
            scoringRules: {
              basePoints: 1000,
              additionalCluePenalty: 150,
              elapsedSecondPenalty: 10,
              incorrectGuessPenalty: 100,
              minimumCorrectScore: 100
            }
          })
        } as Response
      }
      if (url.includes('/cards/deck')) {
        const entityIds = Array.from({ length: 12 }, (_, index) => `ent-${index}`)
        return {
          ok: true,
          json: async () => ({
            entityIds,
            entities: entityIds.map((id) => ({
              id,
              name: id === 'ent-3' ? 'Moses' : id
            }))
          })
        } as Response
      }
      if (url.includes('/cards/resolve')) {
        return {
          ok: true,
          json: async () => ({
            entities: [{ id: 'ent-3', name: 'Moses', previousId: 'ent-3' }],
            entityIds: ['ent-3'],
            scoringVersion: 1,
            scoringRules: {
              basePoints: 1000,
              additionalCluePenalty: 150,
              elapsedSecondPenalty: 10,
              incorrectGuessPenalty: 100,
              minimumCorrectScore: 100
            }
          })
        } as Response
      }
      throw new Error(`Unexpected fetch: ${url}`)
    }))
  })

  it('pins the start button with a summary of the custom game it will start', async () => {
    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    const start = await waitFor(
      () => {
        const button = screen.getByRole('button', { name: /start classic/i })
        expect(button).toBeEnabled()
        return button
      },
      { timeout: 5000 }
    )
    // One start button for the custom game, described by the setup it will use.
    expect(screen.getAllByRole('button', { name: /start (classic|endurance)/i })).toHaveLength(1)
    const summary = screen.getByText(/^Custom game: /)
    expect(start).toHaveAttribute('aria-describedby', summary.id)
    expect(summary.textContent).toMatch(/s per card, new clue every \d+s$/)

    fireEvent.change(screen.getByLabelText(/card timer/i), { target: { value: '45' } })
    fireEvent.change(screen.getByLabelText(/new clue every/i), { target: { value: '10' } })
    expect(screen.getByText(/^Custom game: /).textContent).toMatch(/, 45s per card, new clue every 10s$/)
  })

  it('outlines the custom Start while today\'s challenge is still unplayed', async () => {
    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    await waitFor(() => expect(screen.getByRole('button', { name: /play today/i })).toBeInTheDocument(), {
      timeout: 5000
    })
    expect(screen.getByRole('button', { name: /start classic/i }).className).toContain('border-primary')
  })

  it('starts a ten-round challenge session with the selected timing', async () => {
    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    await waitFor(
      () => expect(screen.getByRole('button', { name: /start classic/i })).toBeEnabled(),
      { timeout: 5000 }
    )
    fireEvent.change(screen.getByLabelText(/new clue every/i), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /start classic/i }))

    await waitFor(() => expect(loadSoloSession()).not.toBeNull())
    expect(loadSoloSession()).toMatchObject({
      variation: 'challenge',
      clueRevealIntervalMs: 5000
    })
    expect(loadSoloSession()?.entityIds).toHaveLength(10)
  })

  it('starts today’s fixed challenge with server-provided rules', async () => {
    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    const playToday = await screen.findByRole('button', { name: /play today/i })
    fireEvent.click(playToday)

    expect(loadSoloSession()).toMatchObject({
      variation: 'daily',
      dailyChallengeId: '2026-10-02-v1',
      entityType: 'all',
      roundDurationMs: 30_000,
      scoringVersion: 1,
      scoringRules: { basePoints: 1000 }
    })
    expect(loadSoloSession()?.entityIds).toHaveLength(10)
  })

  it('labels Nightmare Friday and starts it at 30 seconds', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = String(input)
      if (url.includes('/datasets')) {
        return { ok: true, json: async () => [{ id: 'ds-1', name: 'Bible', is_default: true, source: null, description: null }] } as Response
      }
      if (url.includes('/cards/eligibility')) {
        return { ok: true, json: async () => ({ modes: { any: 12, easy: 12, medium: 0, hard: 0, nightmare: 12 } }) } as Response
      }
      if (url.includes('/cards/daily-challenge')) {
        const entityIds = ['daily-1']
        return {
          ok: true,
          json: async () => ({
            challengeId: '2026-10-16-v1-nightmare',
            challengeVersion: 1,
            dateKey: '2026-10-16',
            datasetId: 'ds-1',
            datasetName: 'Bible',
            difficulty: 'nightmare',
            entityType: 'all',
            roundDurationMs: 30_000,
            clueRevealIntervalMs: 5_000,
            entityIds,
            cards: {
              'daily-1': {
                entity: { id: 'daily-1', name: 'daily-1', type: 'character', aliases: [] },
                clues: [{ order: 1, text: 'daily-1 clue', citations: null }]
              }
            },
            scoringVersion: 1,
            scoringRules: {
              basePoints: 1000,
              additionalCluePenalty: 150,
              elapsedSecondPenalty: 10,
              incorrectGuessPenalty: 100,
              minimumCorrectScore: 100
            }
          })
        } as Response
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response
    }))

    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    expect(await screen.findByText('Nightmare Friday')).toBeInTheDocument()
    expect(screen.queryByText(/seconds per card/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /play today/i }))
    expect(loadSoloSession()).toMatchObject({
      variation: 'daily',
      difficulty: ['nightmare'],
      roundDurationMs: 30_000,
      clueRevealIntervalMs: 5_000,
      dailyChallengeId: '2026-10-16-v1-nightmare'
    })
  })

  it('lets you download today’s completed daily result image', async () => {
    // Fixture day is 2 Oct. On a later real day the card refetches as soon as it
    // paints, which detaches "Completed today" before the assertion reads it.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-02T18:00:00.000Z'))
    localStorage.setItem(
      'whoami-solo-daily-progress',
      JSON.stringify({
        currentStreak: 3,
        bestStreak: 5,
        lastCompletedDate: '2026-10-02',
        summaries: {
          '2026-09-30-v1': { v: 1, challengeId: '2026-09-30-v1', dateKey: '2026-09-30', score: 5100 },
          '2026-10-01-v1': { v: 1, challengeId: '2026-10-01-v1', dateKey: '2026-10-01', score: 4800 }
        },
        results: {
          '2026-10-02-v1': {
            challengeId: '2026-10-02-v1',
            dateKey: '2026-10-02',
            completedAt: '2026-10-02T12:00:00.000Z',
            record: {
              datasetId: 'ds-1',
              difficulty: [],
              entityType: 'all',
              variation: 'daily',
              roundDurationMs: 30_000,
              clueRevealIntervalMs: 5_000,
              correctCount: 8,
              activeElapsedMs: 90_000,
              score: 6400,
              rounds: [],
              achievedAt: '2026-10-02T12:00:00.000Z'
            }
          }
        }
      })
    )

    try {
      renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

      expect(await screen.findByText(/completed today/i)).toBeInTheDocument()
      expect(screen.getByText(/current streak: 3/i)).toBeInTheDocument()
      expect(screen.getByText(/best streak: 5/i)).toBeInTheDocument()
      expect(screen.getByText(/high score: 6,400/i)).toBeInTheDocument()
      expect(screen.getByText(/save or share the image if you want to keep/i)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /download daily result image/i }))
      await waitFor(() => expect(downloadSoloDailyPng).toHaveBeenCalled())
      expect(downloadSoloDailyPng).toHaveBeenCalledWith(
        expect.objectContaining({
          dateKey: '2026-10-02',
          datasetName: 'Bible',
          currentStreak: 3,
          bestStreak: 5
        })
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows progress and starts Review with eligible missed entities only', async () => {
    applyMasteryOutcome({
      eventId: 'miss-1',
      datasetId: 'ds-1',
      entityId: 'ent-3',
      entityName: 'Moses',
      correct: false,
      revealedClueCount: 4
    })
    applyMasteryOutcome({
      eventId: 'miss-2',
      datasetId: 'ds-1',
      entityId: 'not-in-current-deck',
      entityName: 'Noah',
      correct: false,
      revealedClueCount: 5
    })

    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: /progress/i })).toBeInTheDocument()
    expect(screen.getByText(/how learning works/i)).toBeInTheDocument()
    const review = await screen.findByRole('button', { name: /review 2 missed/i })
    await waitFor(() => expect(review).toBeEnabled())
    fireEvent.click(review)

    await waitFor(() =>
      expect(loadSoloSession()).toMatchObject({
        variation: 'review',
        entityType: 'all',
        entityIds: ['ent-3']
      })
    )
    const resolveCall = vi.mocked(fetch).mock.calls.find((call) =>
      String(call[0]).includes('/cards/resolve')
    )
    expect(resolveCall).toBeTruthy()
    expect(resolveCall?.[1]).toMatchObject({ method: 'POST' })
    const body = JSON.parse(String(resolveCall?.[1]?.body))
    expect(body).toMatchObject({
      datasetId: 'ds-1',
      entities: expect.arrayContaining([
        { id: 'ent-3', name: 'Moses' },
        { id: 'not-in-current-deck', name: 'Noah' }
      ])
    })
  })

  it('explains how to unlock Review when nothing needs review yet', async () => {
    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: /progress/i })).toBeInTheDocument()
    expect(screen.getByText(/miss or time out a card/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /review \d+ missed/i })).not.toBeInTheDocument()
  })

  it('shows personal bests without revealing content pool size', async () => {
    const { saveSoloRecord } = await import('../lib/soloSession')
    saveSoloRecord({
      datasetId: 'ds-1',
      difficulty: [],
      entityType: 'character',
      variation: 'challenge',
      roundDurationMs: 30_000,
      clueRevealIntervalMs: 10_000,
      correctCount: 7,
      activeElapsedMs: 90_000,
      achievedAt: '2026-01-01T00:00:00.000Z'
    })
    saveSoloRecord({
      datasetId: 'ds-1',
      difficulty: [],
      entityType: 'character',
      variation: 'endurance',
      roundDurationMs: 30_000,
      clueRevealIntervalMs: 10_000,
      correctCount: 12,
      activeElapsedMs: 120_000,
      achievedAt: '2026-01-02T00:00:00.000Z'
    })

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    await waitFor(() => expect(screen.getByRole('heading', { name: /personal bests/i })).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: /^classic$/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^endurance$/i })).toBeInTheDocument()
    expect(screen.getByText(/7 correct/i)).toBeInTheDocument()
    expect(screen.getByText(/12 correct/i)).toBeInTheDocument()
    expect(screen.getByText(/top 10 per mode/i)).toBeInTheDocument()
    expect(screen.getAllByText(/ago|Jan|2026/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/^Bible$/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/12 character/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/available/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /download classic board image/i }))
    await waitFor(() => expect(downloadSoloBoardPng).toHaveBeenCalled())
    expect(downloadSoloBoardPng).toHaveBeenCalledWith(
      expect.objectContaining({
        variation: 'challenge',
        records: expect.arrayContaining([expect.objectContaining({ correctCount: 7 })])
      })
    )
  })

  it('restores the last selected setup options', async () => {
    const { saveSoloSetupPreferences } = await import('../lib/soloSession')
    saveSoloSetupPreferences({
      datasetId: 'ds-1',
      difficulty: ['easy'],
      entityType: 'character',
      variation: 'endurance',
      roundDurationMs: 45_000,
      clueRevealIntervalMs: 5_000
    })

    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    await waitFor(
      () => expect(screen.getByRole('button', { name: /start endurance/i })).toBeEnabled(),
      { timeout: 5000 }
    )
    expect(screen.getByLabelText(/card timer/i)).toHaveValue('45')
    expect(screen.getByLabelText(/new clue every/i)).toHaveValue('5')
    expect(screen.getByRole('button', { name: /^easy$/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^medium$/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /^hard$/i })).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps the current setup selection after refresh before starting', async () => {
    const firstRender = renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    await waitFor(
      () => expect(screen.getByRole('button', { name: /start classic/i })).toBeEnabled(),
      { timeout: 5000 }
    )

    fireEvent.change(screen.getByLabelText(/card timer/i), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /endurance/i }))

    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /start endurance/i })).toBeEnabled()
      },
      { timeout: 5000 }
    )
    await waitFor(() => {
      expect(localStorage.getItem('whoami-solo-setup')).toContain('"variation":"endurance"')
    })

    firstRender.unmount()

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    await waitFor(
      () => expect(screen.getByRole('button', { name: /start endurance/i })).toBeEnabled(),
      { timeout: 5000 }
    )
    expect(screen.getByLabelText(/card timer/i)).toHaveValue('45')
    expect(screen.getByRole('button', { name: /^easy$/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^medium$/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /start endurance/i })).toBeEnabled()
  })

  it('recovers when datasets first return 500', async () => {
    let datasetCalls = 0
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/datasets')) {
        datasetCalls += 1
        if (datasetCalls === 1) {
          return { ok: false, status: 500, json: async () => ({}) } as Response
        }
        return {
          ok: true,
          json: async () => [{ id: 'ds-1', name: 'Bible', is_default: true, source: null, description: null }]
        } as Response
      }
      if (url.includes('/cards/eligibility')) {
        return {
          ok: true,
          json: async () => ({ modes: { any: 12, easy: 12, medium: 0, hard: 0, nightmare: 0 } })
        } as Response
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /start classic/i })).toBeEnabled()
    )
    expect(screen.queryByText(/failed to load content/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/\(500\)/)).not.toBeInTheDocument()
    expect(datasetCalls).toBe(2)
  })

  it('shows a friendly message when datasets keep failing', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/datasets')) {
        return { ok: false, status: 500, json: async () => ({}) } as Response
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    await waitFor(() =>
      expect(screen.getByText(/couldn't load game content/i)).toBeInTheDocument()
    )
    expect(screen.queryByText(/\(500\)/)).not.toBeInTheDocument()
    expect(screen.queryByText(/failed to load content/i)).not.toBeInTheDocument()
  })

  it('shows local progress, records and the custom game offline with a remembered dataset list', async () => {
    const { saveSoloRecord } = await import('../lib/soloSession')
    saveSoloRecord({
      datasetId: 'ds-1',
      difficulty: [],
      entityType: 'character',
      variation: 'challenge',
      roundDurationMs: 30_000,
      clueRevealIntervalMs: 10_000,
      correctCount: 7,
      activeElapsedMs: 90_000,
      achievedAt: '2026-01-01T00:00:00.000Z'
    })
    localStorage.setItem(
      'whoami-datasets-cache',
      JSON.stringify([{ id: 'ds-1', name: 'Bible', is_default: true, source: null, description: null }])
    )
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    expect(screen.getByRole('heading', { name: /personal bests/i })).toBeInTheDocument()
    expect(screen.getByText(/7 correct/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /custom game/i })).toBeInTheDocument()
    expect(screen.getByText(/internet required to load cards/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/loading content/i)).not.toBeInTheDocument())
    expect(screen.queryByText(/couldn't load game content/i)).not.toBeInTheDocument()
  })

  it('offers to try again when today’s challenge fails to load', async () => {
    const original = vi.mocked(fetch).getMockImplementation()!
    let dailyUp = false
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes('/cards/daily-challenge') && !dailyUp) {
        throw new TypeError('Failed to fetch')
      }
      return original(input, init)
    })

    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )

    const retry = await screen.findByRole('button', { name: /try again/i })
    expect(screen.getByText(/couldn't load today's challenge/i)).toBeInTheDocument()
    dailyUp = true
    fireEvent.click(retry)
    expect(await screen.findByText(/today's challenge/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
  })

  it('checks for a newer Daily when the app comes back to the foreground', async () => {
    renderWithPreferences(
      <MemoryRouter>
        <SoloSetup />
      </MemoryRouter>
    )
    await screen.findByText(/today's challenge/i)
    const dailyCalls = () =>
      vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('/cards/daily-challenge')).length
    const before = dailyCalls()

    // The fixture's challenge is from an earlier day, so it counts as stale.
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(dailyCalls()).toBe(before + 1))
  })

  it('lets you play today’s challenge offline once it has loaded on this device', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const todayChallenge = {
      challengeId: `${today}-v1`,
      challengeVersion: 1,
      dateKey: today,
      datasetId: 'ds-1',
      datasetName: 'Bible',
      difficulty: 'any',
      entityType: 'all',
      roundDurationMs: 30_000,
      clueRevealIntervalMs: 5_000,
      entityIds: ['daily-0'],
      cards: {
        'daily-0': {
          entity: { id: 'daily-0', name: 'daily-0', type: 'character', aliases: [] },
          clues: [{ order: 1, text: 'daily-0 clue', citations: null }]
        }
      },
      scoringVersion: 1,
      scoringRules: {
        basePoints: 1000,
        additionalCluePenalty: 150,
        elapsedSecondPenalty: 10,
        incorrectGuessPenalty: 100,
        minimumCorrectScore: 100
      }
    }
    localStorage.setItem('whoami-daily-challenge-cache', JSON.stringify(todayChallenge))
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })

    renderWithPreferences(<MemoryRouter><SoloSetup /></MemoryRouter>)

    expect(screen.getByText(/today's challenge still works/i)).toBeInTheDocument()
    const playToday = screen.getByRole('button', { name: /play today/i })
    expect(playToday).toBeEnabled()
    fireEvent.click(playToday)
    expect(loadSoloSession()).toMatchObject({ variation: 'daily', dailyChallengeId: `${today}-v1` })
  })
})

