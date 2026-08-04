'use server'

import { getServerClient } from '@/app/lib/supabase/server'
import { LEARNED_RULE_PRIORITY } from '@/app/lib/categoryMatcher'

export type RecategorizeScope =
  | { type: 'item'; itemId: string; description: string | null }
  | { type: 'description'; description: string }
  | { type: 'expense'; expenseId: string }

export type RecategorizeResult =
  | {
      ok: true
      /** A learned rule now maps this exact description to the category. */
      learned: boolean
      /** Older items with the same description that this call moved. */
      backfilled: number
      /** Older items with the same description still on a different category. */
      backfillable: number
    }
  | { error: string }

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, '\\$&')
}

/**
 * Change a category from the UI.
 *
 * The edited row always moves. Previously saved items with the same product
 * description only move when `applyToPast` is set — the caller offers that as
 * a second step, so one correction never silently rewrites months of history.
 * Either way the correction is learned: the exact description is stored as a
 * high-priority rule so future scans of this product classify the same way.
 */
export async function recategorize(input: {
  scope: RecategorizeScope
  categoryId: string | null
  applyToPast?: boolean
}): Promise<RecategorizeResult> {
  let supabase
  try {
    supabase = await getServerClient()
  } catch {
    return { error: 'Database is not configured. Add Supabase environment variables to .env.local.' }
  }

  // Server Actions are reachable by direct POST, not only through the UI.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You need to be signed in to change categories.' }

  const { scope, categoryId } = input
  const empty = { ok: true as const, learned: false, backfilled: 0, backfillable: 0 }

  if (scope.type === 'expense') {
    const { error } = await supabase
      .from('expenses')
      .update({ category_id: categoryId })
      .eq('id', scope.expenseId)
    if (error) return { error: error.message }
    return empty
  }

  if (scope.type === 'item') {
    const { error } = await supabase
      .from('expense_items')
      .update({ category_id: categoryId })
      .eq('id', scope.itemId)
    if (error) return { error: error.message }
  }

  const description = scope.description?.trim()
  if (!description) return empty

  // A product row on a category page *is* the group of items with that name,
  // so editing it means all of them; a single line item is opt-in.
  const applyToPast = input.applyToPast ?? scope.type === 'description'
  const pattern = escapeLike(description)

  let backfilled = 0
  let backfillable = 0

  if (applyToPast) {
    let update = supabase
      .from('expense_items')
      .update({ category_id: categoryId })
      .ilike('description', pattern)
    if (scope.type === 'item') update = update.neq('id', scope.itemId)

    const { data, error } = await update.select('id')
    if (error) {
      if (scope.type === 'description') return { error: error.message }
      console.error('[recategorize] backfill failed:', error.message)
    }
    backfilled = data?.length ?? 0
  } else {
    let count = supabase
      .from('expense_items')
      .select('id', { count: 'exact', head: true })
      .ilike('description', pattern)
    if (scope.type === 'item') count = count.neq('id', scope.itemId)
    // Items already on the target category need no backfill. `neq` never
    // matches NULL, so uncategorized rows are pulled in explicitly.
    count = categoryId
      ? count.or(`category_id.is.null,category_id.neq.${categoryId}`)
      : count.not('category_id', 'is', null)

    const { count: n, error } = await count
    if (error) console.error('[recategorize] backfill count failed:', error.message)
    backfillable = n ?? 0
  }

  // Learn the correction: replace any earlier rule keyed to this exact
  // description. Curated rules are short keywords, so a full product
  // description can only ever collide with an earlier learned rule.
  let learned = false
  if (categoryId) {
    const { error: deleteError } = await supabase
      .from('category_rules')
      .delete()
      .ilike('match_text', pattern)
    const { error: insertError } = deleteError
      ? { error: deleteError }
      : await supabase.from('category_rules').insert({
          category_id: categoryId,
          match_text: description,
          language: 'any',
          priority: LEARNED_RULE_PRIORITY,
        })
    if (insertError) {
      console.error(
        '[recategorize] could not save learned rule (run supabase/rls_learned_rules.sql):',
        insertError.message
      )
    } else {
      learned = true
    }
  }

  return { ok: true, learned, backfilled, backfillable }
}

/**
 * Drop a learned rule. The items it already moved keep their category —
 * this only stops the rule from classifying future scans.
 */
export async function forgetLearnedRule(
  ruleId: string
): Promise<{ ok: true } | { error: string }> {
  let supabase
  try {
    supabase = await getServerClient()
  } catch {
    return { error: 'Database is not configured.' }
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You need to be signed in.' }

  const { error } = await supabase
    .from('category_rules')
    .delete()
    .eq('id', ruleId)
    .eq('priority', LEARNED_RULE_PRIORITY)

  if (error) return { error: error.message }
  return { ok: true }
}
