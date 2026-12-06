import type React from "react"
import { useState } from "react"
import { Check, Pencil, Plus, Trash2, X } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { useCategories } from "@/hooks/use-catalog-lookups"
import { invalidateProducts, MAX } from "./product-options"

interface CategoryDialogProps {
  open: boolean
  onClose: () => void
  /** Se llama con la categoría creada (el modal de producto la deja seleccionada). */
  onCreated?: (category: { id: string; name: string }) => void
  /** Se llama tras borrar una categoría (el modal limpia su selección si era esa). */
  onDeleted?: (id: string) => void
}

/** Alta, renombrado y borrado de categorías. */
export function CategoryDialog({ open, onClose, onCreated, onDeleted }: CategoryDialogProps) {
  const queryClient = useQueryClient()
  const categories = useCategories()
  const create = $api.useMutation("post", "/api/v1/categories")
  const rename = $api.useMutation("patch", "/api/v1/categories/{category_id}")
  const remove = $api.useMutation("delete", "/api/v1/categories/{category_id}")
  const busy = create.isPending || rename.isPending || remove.isPending

  const [newName, setNewName] = useState("")
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const invalidateCategories = () => queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/categories"] })

  const onError = (err: unknown) => {
    const code = apiErrorCode(err)
    setError(apiErrorMessage(code))
    // La categoría ya no existe: se refresca para que desaparezca de la lista.
    if (code === "category_not_found") void invalidateCategories()
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const name = newName.trim()
    if (!name) {
      setError("Ingresá el nombre de la categoría.")
      return
    }
    setError(null)
    create.mutate(
      { body: { name } },
      {
        onSuccess: (created) => {
          setNewName("")
          void invalidateCategories()
          onCreated?.({ id: created.id, name: created.name })
        },
        onError,
      },
    )
  }

  const handleRename = (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !editing) return
    const name = editing.name.trim()
    if (!name) {
      setError("Ingresá el nombre de la categoría.")
      return
    }
    const current = categories.data?.items.find((c) => c.id === editing.id)
    if (current?.name === name) {
      setEditing(null)
      return
    }
    setError(null)
    rename.mutate(
      { params: { path: { category_id: editing.id } }, body: { name } },
      {
        onSuccess: () => {
          setEditing(null)
          void invalidateCategories()
          void invalidateProducts(queryClient) // la lista muestra el nombre de la categoría
        },
        onError,
      },
    )
  }

  const handleDelete = (id: string) => {
    if (busy) return
    setError(null)
    remove.mutate(
      { params: { path: { category_id: id } } },
      {
        onSuccess: () => {
          setConfirmingId(null)
          void invalidateCategories()
          void invalidateProducts(queryClient)
          onDeleted?.(id)
        },
        onError: (err) => {
          setConfirmingId(null)
          onError(err)
        },
      },
    )
  }

  const items = categories.data?.items ?? []

  const renderList = () => {
    if (categories.isPending) {
      return (
        <div role="status" aria-label="Cargando categorías" className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )
    }
    if (categories.isError) {
      return (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-destructive">
          <span>{apiErrorMessage(apiErrorCode(categories.error))}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void categories.refetch()}>
            Reintentar
          </Button>
        </div>
      )
    }
    if (items.length === 0) return <p className="text-sm text-muted-foreground">Todavía no hay categorías.</p>
    return (
      <ul className="divide-y rounded-lg border">
        {items.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 p-2">
            {editing?.id === c.id ? (
              <form onSubmit={handleRename} className="flex flex-1 items-center gap-2">
                <Input
                  aria-label="Nombre de la categoría"
                  value={editing.name}
                  maxLength={MAX.category}
                  autoFocus
                  onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                />
                <Button type="submit" size="sm" disabled={busy}>
                  <Check aria-hidden className="w-4 h-4 mr-1" />
                  Guardar
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(null)}>
                  Cancelar
                </Button>
              </form>
            ) : confirmingId === c.id ? (
              <>
                <span className="text-sm text-foreground">¿Eliminar “{c.name}”?</span>
                <span className="flex gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    aria-label={`Confirmar eliminación de ${c.name}`}
                    disabled={busy}
                    onClick={() => handleDelete(c.id)}
                  >
                    Eliminar
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmingId(null)}>
                    Cancelar
                  </Button>
                </span>
              </>
            ) : (
              <>
                <span className="text-foreground">{c.name}</span>
                <span className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Renombrar ${c.name}`}
                    disabled={busy}
                    onClick={() => {
                      setError(null)
                      setConfirmingId(null)
                      setEditing({ id: c.id, name: c.name })
                    }}
                  >
                    <Pencil aria-hidden className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    aria-label={`Eliminar ${c.name}`}
                    disabled={busy}
                    onClick={() => {
                      setError(null)
                      setEditing(null)
                      setConfirmingId(c.id)
                    }}
                  >
                    <Trash2 aria-hidden className="w-4 h-4" />
                  </Button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Categorías</DialogTitle>
          <DialogDescription>
            Creá, renombrá o eliminá categorías. Una categoría con productos no se puede eliminar.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="flex items-end gap-2">
          <div className="flex-1">
            <Label htmlFor="new-category" className="text-foreground">
              Nueva categoría
            </Label>
            <Input
              id="new-category"
              value={newName}
              maxLength={MAX.category}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy}>
            <Plus aria-hidden className="w-4 h-4 mr-1" />
            Agregar
          </Button>
        </form>

        {renderList()}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            <X aria-hidden className="w-4 h-4 mr-1" />
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
