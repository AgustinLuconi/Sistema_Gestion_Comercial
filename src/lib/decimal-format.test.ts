import { expect, it } from "vitest"

import { formatMoneyText, formatQuantityText } from "./decimal-format"
import { formatBusinessDateTime } from "./format"

it("formatea montos de texto decimal sin pasar por Number", () => {
  expect(formatMoneyText("163.3500")).toBe("$163,35")
  expect(formatMoneyText("10.1234")).toBe("$10,1234")
  expect(formatMoneyText("100.0000")).toBe("$100,00")
  expect(formatMoneyText("163.3500", 4)).toBe("$163,3500")
  expect(formatMoneyText("9999999999.9999", 4)).toBe("$9.999.999.999,9999")
  expect(formatMoneyText("no es un número")).toBe("no es un número")
})

it("formatea cantidades con signo opcional", () => {
  expect(formatQuantityText("15.000")).toBe("15")
  expect(formatQuantityText("2.500")).toBe("2,5")
  expect(formatQuantityText("1250.000")).toBe("1.250")
  expect(formatQuantityText("5.500", true)).toBe("+5,5")
  expect(formatQuantityText("-3.000", true)).toBe("−3")
  expect(formatQuantityText("0.000", true)).toBe("0")
})

it("muestra las fechas del servidor en la zona de Buenos Aires", () => {
  expect(formatBusinessDateTime("2026-03-11T02:30:00Z")).toBe("10 mar 2026, 23:30")
  expect(formatBusinessDateTime("2026-03-10T03:00:00Z")).toBe("10 mar 2026, 00:00")
  expect(formatBusinessDateTime("basura")).toBe("basura")
})

it("formatea porcentajes de texto con 2 decimales", async () => {
  const { formatPercentText } = await import("./decimal-format")
  expect(formatPercentText("38.7818")).toBe("38,78%")
  expect(formatPercentText("21")).toBe("21,00%")
})
