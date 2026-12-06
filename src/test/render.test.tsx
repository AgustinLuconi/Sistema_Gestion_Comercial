// @vitest-environment jsdom
import { useQuery } from "@tanstack/react-query"
import { cleanup, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"

import { useAuth } from "@/auth/use-auth"

import { mockFetch } from "./fetch-mock"
import { renderWithProviders } from "./render"

let restore: (() => void) | undefined
afterEach(() => {
  cleanup()
  restore?.()
})

function Probe() {
  const { data } = useQuery({
    queryKey: ["x"],
    queryFn: async () => (await fetch("/api/v1/x")).json() as Promise<{ name: string }>,
  })
  const auth = useAuth()
  return (
    <p>
      {data?.name ?? "cargando"} / {auth.me?.tenant.name}
    </p>
  )
}

it("provee QueryClient y auth", async () => {
  const mock = mockFetch({ "GET /api/v1/x": { name: "dato" } })
  restore = mock.restore
  renderWithProviders(<Probe />)
  expect(await screen.findByText(/dato \/ Comercio de prueba/)).toBeTruthy()
})
