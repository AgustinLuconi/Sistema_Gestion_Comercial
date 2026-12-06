// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import { lastPage, useClampedPage } from "./use-clamped-page"

it("lastPage: redondea hacia arriba y nunca baja de 1", () => {
  expect(lastPage(0, 20)).toBe(1)
  expect(lastPage(20, 20)).toBe(1)
  expect(lastPage(21, 20)).toBe(2)
})

it("lleva la página a la última válida cuando se pasó", () => {
  const setPage = vi.fn()
  renderHook(() => useClampedPage(2, 20, 20, setPage))
  expect(setPage).toHaveBeenCalledExactlyOnceWith(1)
})

it("total 0 lleva a la página 1", () => {
  const setPage = vi.fn()
  renderHook(() => useClampedPage(3, 0, 20, setPage))
  expect(setPage).toHaveBeenCalledWith(1)
})

it("no cambia una página válida ni actúa sin datos", () => {
  const setPage = vi.fn()
  renderHook(() => useClampedPage(2, 21, 20, setPage))
  renderHook(() => useClampedPage(5, undefined, 20, setPage))
  expect(setPage).not.toHaveBeenCalled()
})
