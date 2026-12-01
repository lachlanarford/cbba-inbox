const PAGE_SIZE = 1000
const ID_CHUNK = 100
const MAX_PAGES = 100

type PageResult = { data: unknown[] | null; error: { message: string } | null }

export interface RangeQuery {
  range: (from: number, to: number) => PromiseLike<PageResult>
}

// PostgREST returns at most 1000 rows unless the query sets a range.
// Page through the full result so report totals are not silently truncated.
export async function fetchAll<T>(build: () => RangeQuery): Promise<T[]> {
  const rows: T[] = []
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    const from = pageIndex * PAGE_SIZE
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
  throw new Error('Report query exceeded 100000 rows')
}

// Large id lists blow the request URL, so chunk them and page each chunk.
export async function fetchAllByIds<T>(
  ids: string[],
  build: (chunk: string[]) => RangeQuery,
): Promise<T[]> {
  if (ids.length === 0) return []
  const rows: T[] = []
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK)
    rows.push(...await fetchAll<T>(() => build(chunk)))
  }
  return rows
}
