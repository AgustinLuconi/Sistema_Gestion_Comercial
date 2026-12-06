// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { DataPagination } from "./data-pagination"

afterEach(cleanup)

it("muestra la página y navega con Anterior y Siguiente", async () => {
  const onPageChange = vi.fn()
  render(<DataPagination page={2} pageSize={10} total={25} onPageChange={onPageChange} />)
  expect(screen.getByText("Página 2 de 3")).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: "Página anterior" }))
  expect(onPageChange).toHaveBeenLastCalledWith(1)
  await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
  expect(onPageChange).toHaveBeenLastCalledWith(3)
})

it("deshabilita los extremos", () => {
  const { rerender } = render(<DataPagination page={1} pageSize={10} total={25} onPageChange={() => {}} />)
  expect(screen.getByRole("button", { name: "Página anterior" }).hasAttribute("disabled")).toBe(true)
  expect(screen.getByRole("button", { name: "Página siguiente" }).hasAttribute("disabled")).toBe(false)
  rerender(<DataPagination page={3} pageSize={10} total={25} onPageChange={() => {}} />)
  expect(screen.getByRole("button", { name: "Página siguiente" }).hasAttribute("disabled")).toBe(true)
})

it("no renderiza controles con total 0", () => {
  render(<DataPagination page={1} pageSize={10} total={0} onPageChange={() => {}} />)
  expect(screen.queryByRole("button")).toBeNull()
})
