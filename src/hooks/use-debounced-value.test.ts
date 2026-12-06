// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { useDebouncedValue } from "./use-debounced-value"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it("emite el último valor tras 300 ms por defecto", () => {
  const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v), { initialProps: { v: "a" } })
  rerender({ v: "ab" })
  rerender({ v: "abc" })
  expect(result.current).toBe("a")
  act(() => void vi.advanceTimersByTime(299))
  expect(result.current).toBe("a")
  act(() => void vi.advanceTimersByTime(1))
  expect(result.current).toBe("abc")
})

it("respeta un retardo propio", () => {
  const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 50), { initialProps: { v: 1 } })
  rerender({ v: 2 })
  act(() => void vi.advanceTimersByTime(50))
  expect(result.current).toBe(2)
})
