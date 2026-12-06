import type { components } from "@/api/schema"

export type IvaCondition = components["schemas"]["IvaCondition"]
export type DocType = components["schemas"]["DocType"]
export type CustomerCategory = components["schemas"]["CustomerCategory"]

/** Condiciones frente al IVA de la API, con su texto en español (el primero es el valor por defecto). */
export const IVA_OPTIONS: ReadonlyArray<{ value: IvaCondition; label: string }> = [
  { value: "consumidor_final", label: "Consumidor final" },
  { value: "responsable_inscripto", label: "Responsable inscripto" },
  { value: "monotributo", label: "Monotributista" },
  { value: "exento", label: "Exento" },
]

export const DOC_OPTIONS: ReadonlyArray<{ value: DocType; label: string }> = [
  { value: "cuit", label: "CUIT" },
  { value: "cuil", label: "CUIL" },
  { value: "dni", label: "DNI" },
]

export const CATEGORY_OPTIONS: readonly CustomerCategory[] = ["VIP", "Premium", "Regular", "Nuevo"]

export const ivaLabel = (value: IvaCondition) => IVA_OPTIONS.find((o) => o.value === value)?.label ?? value
