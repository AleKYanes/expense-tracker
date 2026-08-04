'use client'

import { useState, useTransition, type ChangeEvent } from 'react'
import { useRouter } from 'next/navigation'
import { recategorize, type RecategorizeScope } from '@/app/actions/recategorize'

type CategoryOption = { id: string; name: string; color: string | null }

type Offer = { categoryId: string | null; count: number }

/**
 * Inline category dropdown.
 *
 * Changing it moves this row and teaches the app to classify the same product
 * this way next time. Older items with the same name are left alone unless you
 * take the offered backfill.
 */
export default function CategoryEditor({
  categories,
  value,
  scope,
}: {
  categories: CategoryOption[]
  value: string | null
  scope: RecategorizeScope
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [offer, setOffer] = useState<Offer | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const current = value ? categories.find((c) => c.id === value) : null

  function handleChange(e: ChangeEvent<HTMLSelectElement>) {
    const categoryId = e.target.value || null
    setError(null)
    setOffer(null)
    setDone(null)
    startTransition(async () => {
      const result = await recategorize({ scope, categoryId })
      if ('error' in result) {
        setError(result.error)
        return
      }
      if (result.backfillable > 0) setOffer({ categoryId, count: result.backfillable })
      else if (result.backfilled > 0) setDone(`${result.backfilled} older items updated`)
      router.refresh()
    })
  }

  function applyToPast() {
    if (!offer) return
    startTransition(async () => {
      const result = await recategorize({
        scope,
        categoryId: offer.categoryId,
        applyToPast: true,
      })
      if ('error' in result) {
        setError(result.error)
        return
      }
      setOffer(null)
      setDone(`${result.backfilled} older items updated`)
      router.refresh()
    })
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className="inline-block w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: current?.color ?? '#94a3b8' }}
      />
      <select
        value={value ?? ''}
        onChange={handleChange}
        disabled={isPending}
        aria-label="Category"
        className={`text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 rounded-lg pl-1.5 pr-1 py-1 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-opacity ${
          isPending ? 'opacity-50' : ''
        }`}
      >
        <option value="">— Uncategorized —</option>
        {categories.map((cat) => (
          <option key={cat.id} value={cat.id}>
            {cat.name}
          </option>
        ))}
      </select>

      {offer && (
        <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <button
            type="button"
            onClick={applyToPast}
            disabled={isPending}
            className="underline underline-offset-2 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
          >
            Also fix {offer.count} older {offer.count === 1 ? 'item' : 'items'}
          </button>
          <button
            type="button"
            onClick={() => setOffer(null)}
            aria-label="Dismiss"
            className="hover:text-gray-700 dark:hover:text-gray-200"
          >
            ×
          </button>
        </span>
      )}

      {done && <span className="text-xs text-gray-400 dark:text-gray-500">{done}</span>}
      {error && <span className="text-xs text-red-500">{error}</span>}
    </span>
  )
}
