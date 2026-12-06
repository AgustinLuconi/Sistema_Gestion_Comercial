import { describe, expect, it } from "vitest"

import vectors from "../../contracts/pricing-vectors.json"
import { computeSalePrice } from "./pricing"

type Vector = {
  name: string
  cost: string
  markup_pct: string
  iva_pct: string
  ganancias_pct: string
  iibb_pct: string
  otros_pct: string
  sale_price: string
}

describe("computeSalePrice", () => {
  it.each(vectors as Vector[])("coincide con el backend: $name", (v) => {
    expect(
      computeSalePrice({
        cost: v.cost,
        markupPct: v.markup_pct,
        ivaPct: v.iva_pct,
        gananciasPct: v.ganancias_pct,
        iibbPct: v.iibb_pct,
        otrosPct: v.otros_pct,
      }),
    ).toBe(v.sale_price)
  })

  const base = { cost: "100", markupPct: "35", ivaPct: "21", gananciasPct: "0", iibbPct: "0", otrosPct: "0" }

  it.each(["", "  ", "abc", "-1", "NaN", "Infinity", "-Infinity"])("entrada %j en el costo da 0.0000", (cost) => {
    expect(computeSalePrice({ ...base, cost })).toBe("0.0000")
  })

  it("un porcentaje inválido o negativo da 0.0000", () => {
    expect(computeSalePrice({ ...base, ivaPct: "x" })).toBe("0.0000")
    expect(computeSalePrice({ ...base, markupPct: "-5" })).toBe("0.0000")
    expect(computeSalePrice({ ...base, otrosPct: "" })).toBe("0.0000")
  })

  it("no altera la configuración global de Decimal", async () => {
    const { default: Decimal } = await import("decimal.js")
    const before = Decimal.precision
    computeSalePrice(base)
    expect(Decimal.precision).toBe(before)
  })
})
