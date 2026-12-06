import type { components } from "@/api/schema"

export type Role = components["schemas"]["Role"]

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Dueño",
  admin: "Administrador",
  cashier: "Cajero",
}
