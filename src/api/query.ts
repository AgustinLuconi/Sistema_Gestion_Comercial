import { QueryClient } from "@tanstack/react-query"
import createQueryClient from "openapi-react-query"
import { api } from "./client"

export const queryClient = new QueryClient()
export const $api = createQueryClient(api)
