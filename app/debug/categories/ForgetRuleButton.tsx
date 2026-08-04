'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { forgetLearnedRule } from '@/app/actions/recategorize'

export default function ForgetRuleButton({ ruleId }: { ruleId: string }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function handleClick() {
    setError(null)
    startTransition(async () => {
      const result = await forgetLearnedRule(ruleId)
      if ('error' in result) setError(result.error)
      else router.refresh()
    })
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className="text-xs text-gray-400 dark:text-gray-500 hover:text-red-600 dark:hover:text-red-400 underline underline-offset-2 disabled:opacity-50"
      >
        Forget
      </button>
      {error && <span className="text-xs text-red-500">{error}</span>}
    </span>
  )
}
