import { describe, expect, it } from "vitest"

import vectors from "../../contracts/pricing-vectors.json"
import { computeSalePrice, computeSalePriceUnbounded } from "./pricing"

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
    const input = {
        cost: v.cost,
        markupPct: v.markup_pct,
        ivaPct: v.iva_pct,
        gananciasPct: v.ganancias_pct,
        iibbPct: v.iibb_pct,
        otrosPct: v.otros_pct,
    }
    // La fórmula pura reproduce todos los vectores; con campos dentro de los límites del API, la validada también.
    expect(computeSalePriceUnbounded(input)).toBe(v.sale_price)
    const withinApiLimits = Number(v.markup_pct) < 1000 && [v.iva_pct, v.ganancias_pct, v.iibb_pct, v.otros_pct].every((p) => Number(p) < 1000)
    if (withinApiLimits) expect(computeSalePrice(input)).toBe(v.sale_price)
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

  const price = (over: Partial<typeof base>) => computeSalePrice({ ...base, ...over })

  it("acepta los literales que acepta el backend", () => {
    expect(price({ cost: "1e3", markupPct: "0", ivaPct: "0" })).toBe("1000.0000")
    expect(price({ cost: " 5 ", markupPct: "0", ivaPct: "0" })).toBe("5.0000")
    expect(price({ cost: "+5", markupPct: "0", ivaPct: "0" })).toBe("5.0000")
    expect(price({ cost: ".5", markupPct: "0", ivaPct: "0" })).toBe("0.5000")
    expect(price({ cost: "5.", markupPct: "0", ivaPct: "0" })).toBe("5.0000")
    expect(price({ cost: "0.50000", markupPct: "0", ivaPct: "0" })).toBe("0.5000")
    expect(price({ cost: "9999999999.9999", markupPct: "0", ivaPct: "0" })).toBe("9999999999.9999")
    expect(price({ markupPct: "999.9999", ivaPct: "0" })).toBe("1099.9999")
  })

  it.each(["0x10", "0b11", "0o7", "1_0", "1,5", "1e", "--1", "1 2"])("rechaza el literal %j", (v) => {
    expect(price({ cost: v })).toBe("0.0000")
    expect(price({ ivaPct: v })).toBe("0.0000")
  })

  it("rechaza lo que el backend rechaza con 422", () => {
    expect(price({ cost: "0.00005" })).toBe("0.0000") // 5 decimales
    expect(price({ cost: "12345678901" })).toBe("0.0000") // más de 10 enteros
    expect(price({ cost: "123456789012345" })).toBe("0.0000") // 15 dígitos
    expect(price({ markupPct: "1000" })).toBe("0.0000") // sobre el tope 999.9999
    expect(price({ ivaPct: "1e3" })).toBe("0.0000")
    expect(price({ ivaPct: "0.00005" })).toBe("0.0000")
  })

  it("entradas con exponentes o longitudes enormes se rechazan sin colgarse", () => {
    const hostile = ["1e99999999", "1e9999999", "1e-99999999", "-1e99999999", "9".repeat(100_000), " ".repeat(100_000)]
    for (const v of hostile) {
      for (const field of ["cost", "markupPct", "ivaPct", "gananciasPct", "iibbPct", "otrosPct"] as const) {
        expect(price({ [field]: v })).toBe("0.0000")
      }
    }
  })

  it("bordes de 10 enteros y ceros a la izquierda, como pydantic", () => {
    const zero = { markupPct: "0", ivaPct: "0" }
    expect(price({ cost: "9999999999.0000", ...zero })).toBe("9999999999.0000")
    expect(price({ cost: "10000000000", ...zero })).toBe("0.0000")
    expect(price({ cost: "10000000000.0000", ...zero })).toBe("0.0000")
    expect(price({ cost: "1e9", ...zero })).toBe("1000000000.0000")
    expect(price({ cost: "1e10", ...zero })).toBe("0.0000")
    expect(price({ cost: "0000000000001.5", ...zero })).toBe("1.5000")
    expect(price({ cost: "1e-4", ...zero })).toBe("0.0001")
    expect(price({ cost: "1e-5", ...zero })).toBe("0.0000")
  })

  it("borde x.xxxx5 redondea hacia arriba", () => {
    // Empates exactos en el quinto decimal: half-up sube; half-even habría dejado 0.0004.
    expect(price({ cost: "0.0003", markupPct: "50", ivaPct: "0" })).toBe("0.0005") // 0.00045 → 0.0005
    expect(price({ cost: "0.0005", markupPct: "50", ivaPct: "0" })).toBe("0.0008") // 0.00075 → 0.0008
  })

  it("no altera la configuración global de Decimal", async () => {
    const { default: Decimal } = await import("decimal.js")
    const before = Decimal.precision
    computeSalePrice(base)
    expect(Decimal.precision).toBe(before)
  })
})
