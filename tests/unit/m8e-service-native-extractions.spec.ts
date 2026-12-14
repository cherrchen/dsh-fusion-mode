/**
 * Defensive default arms extracted from service.ts for observability.
 *
 * Each helper keeps the exact guard the production site used; the production
 * call sites now delegate to it. These direct oracles exercise both arms that a
 * real native ask, a real redacted operation and a real JSON serialization can
 * never reach on their own.
 *
 * @module tests/unit/m8e-service-native-extractions
 */

import { describe, expect, it } from 'vitest'
import {
  canonicalSerialized,
  removeAsk,
  renderRedacted,
} from '../../packages/host/src/service.ts'

describe('native helper default arms', () => {
  it('removes a selected ask and tolerates one that already vanished', () => {
    const first = { id: 'first' }
    const second = { id: 'second' }
    const present = [first, second]
    removeAsk(present, first)
    expect(present).toEqual([second])

    const absent = [first]
    removeAsk(absent, second)
    expect(absent).toEqual([first])
  })

  it('renders a plain record as JSON and every non-record as its string form', () => {
    expect(renderRedacted({ token: '[redacted]' })).toBe('{"token":"[redacted]"}')
    expect(renderRedacted('[redacted]')).toBe('[redacted]')
    expect(renderRedacted(7)).toBe('7')
  })

  it('canonicalizes an empty serialization to an object literal', () => {
    expect(canonicalSerialized('')).toBe('{}')
    expect(canonicalSerialized('{"value":1}')).toBe('{"value":1}')
  })
})
