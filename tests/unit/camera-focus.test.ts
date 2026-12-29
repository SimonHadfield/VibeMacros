import {
  hasFocusCapability,
  triggerTapRefocus,
  type FocusTrackLike,
} from '../../frontend/src/lib/camera-focus'

describe('hasFocusCapability', () => {
  it('returns true when track exposes controllable focusMode values', () => {
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({ focusMode: ['continuous'] }),
      applyConstraints: jest.fn().mockResolvedValue(undefined),
    }
    expect(hasFocusCapability(track)).toBe(true)
  })

  it('returns false for null, ended, or capability-less tracks', () => {
    expect(hasFocusCapability(null)).toBe(false)
    const ended: FocusTrackLike = {
      readyState: 'ended',
      getCapabilities: () => ({ focusMode: ['continuous', 'single-shot'] }),
      applyConstraints: jest.fn().mockResolvedValue(undefined),
    }
    expect(hasFocusCapability(ended)).toBe(false)

    const empty: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({ focusMode: [] }),
      applyConstraints: jest.fn().mockResolvedValue(undefined),
    }
    expect(hasFocusCapability(empty)).toBe(false)
  })
})

describe('triggerTapRefocus', () => {
  it('uses single-shot without pointsOfInterest when POI is not advertised and returns to continuous at 650ms', async () => {
    const applyConstraints = jest.fn().mockResolvedValue(undefined)
    const scheduled: Array<{ fn: () => void; delayMs: number }> = []
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({ focusMode: ['continuous', 'single-shot'] }),
      applyConstraints,
    }

    const res = await triggerTapRefocus(track, { x: 0.4, y: 0.6 }, (fn, delayMs) => {
      scheduled.push({ fn, delayMs })
    })

    expect(res).toEqual({ focused: true, strategy: 'single-shot' })
    expect(applyConstraints).toHaveBeenCalledTimes(1)
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'single-shot' }],
    })
    expect(scheduled).toHaveLength(1)
    expect(scheduled[0].delayMs).toBe(650)

    scheduled[0].fn()
    expect(applyConstraints).toHaveBeenCalledTimes(2)
    expect(applyConstraints).toHaveBeenLastCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    })
  })

  it('tries single-shot with pointsOfInterest when advertised and falls back to plain single-shot if rejected', async () => {
    const applyConstraints = jest
      .fn()
      .mockRejectedValueOnce(new Error('POI rejected'))
      .mockResolvedValue(undefined)
    const scheduled: Array<{ fn: () => void; delayMs: number }> = []
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({
        focusMode: ['continuous', 'single-shot'],
        pointsOfInterest: true,
      }),
      applyConstraints,
    }

    const res = await triggerTapRefocus(track, { x: 0.2, y: 0.8 }, (fn, delayMs) => {
      scheduled.push({ fn, delayMs })
    })

    expect(res).toEqual({ focused: true, strategy: 'single-shot' })
    expect(applyConstraints).toHaveBeenNthCalledWith(1, {
      advanced: [{ focusMode: 'single-shot', pointsOfInterest: [{ x: 0.2, y: 0.8 }] }],
    })
    expect(applyConstraints).toHaveBeenNthCalledWith(2, {
      advanced: [{ focusMode: 'single-shot' }],
    })
    expect(scheduled).toHaveLength(1)
    expect(scheduled[0].delayMs).toBe(650)
  })

  it('toggles manual with nudged focusDistance then restores continuous at 180ms when single-shot is absent', async () => {
    const applyConstraints = jest.fn().mockResolvedValue(undefined)
    const scheduled: Array<{ fn: () => void; delayMs: number }> = []
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({
        focusMode: ['continuous', 'manual'],
        focusDistance: { min: 0.1, max: 10, step: 0.1 },
      }),
      getSettings: () => ({ focusMode: 'continuous', focusDistance: 1.5 }),
      applyConstraints,
    }

    const res = await triggerTapRefocus(track, { x: 0.5, y: 0.5 }, (fn, delayMs) => {
      scheduled.push({ fn, delayMs })
    })

    expect(res).toEqual({ focused: true, strategy: 'manual-toggle' })
    expect(applyConstraints).toHaveBeenCalledTimes(1)
    const firstArg = applyConstraints.mock.calls[0][0]
    expect(firstArg.advanced[0].focusMode).toBe('manual')
    expect(typeof firstArg.advanced[0].focusDistance).toBe('number')
    expect(firstArg.advanced[0].focusDistance).toBeGreaterThanOrEqual(0.1)
    expect(firstArg.advanced[0].focusDistance).toBeLessThanOrEqual(10)
    expect(scheduled).toHaveLength(1)
    expect(scheduled[0].delayMs).toBe(180)

    scheduled[0].fn()
    expect(applyConstraints).toHaveBeenLastCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    })
  })

  it('re-applies continuous when only continuous is advertised', async () => {
    const applyConstraints = jest.fn().mockResolvedValue(undefined)
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({ focusMode: ['continuous'] }),
      applyConstraints,
    }

    const res = await triggerTapRefocus(track, { x: 0.5, y: 0.5 }, () => undefined)
    expect(res).toEqual({ focused: true, strategy: 'continuous' })
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    })
  })

  it('does not call applyConstraints when focus modes are unsupported', async () => {
    const applyConstraints = jest.fn().mockResolvedValue(undefined)
    const track: FocusTrackLike = {
      readyState: 'live',
      getCapabilities: () => ({}),
      applyConstraints,
    }

    const res = await triggerTapRefocus(track, { x: 0.5, y: 0.5 }, () => undefined)
    expect(res).toEqual({ focused: false, strategy: 'unsupported' })
    expect(applyConstraints).not.toHaveBeenCalled()
  })
})
