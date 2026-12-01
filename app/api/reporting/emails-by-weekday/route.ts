import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAll, type RangeQuery } from '@/lib/reporting/fetch-all'

export const maxDuration = 60

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

interface EmailRow {
  created_at: string
}

interface MessageQuery extends RangeQuery {
  eq: (column: string, value: string | boolean) => MessageQuery
  gte: (column: string, value: string) => MessageQuery
  lte: (column: string, value: string) => MessageQuery
  order: (column: string, options: { ascending: boolean }) => MessageQuery
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? thirtyDaysAgo()
  const to = url.searchParams.get('to') ?? today()
  const channel = url.searchParams.get('channel') ?? ''
  const department = url.searchParams.get('department') ?? ''
  const tz = url.searchParams.get('tz') ?? 'Australia/Sydney'

  if (channel && channel !== 'gmail') {
    return NextResponse.json({ days: emptyDays(), total: 0, excluded: true })
  }

  try {
    const supabase = createServiceClient()
    const rows = await fetchAll<EmailRow>(() => {
      let query = (supabase.from('messages') as unknown as {
        select: (columns: string) => MessageQuery
      })
        .select('created_at, conversations!inner(channel)')
        .eq('sender_type', 'contact')
        .eq('is_internal_note', false)
        .eq('conversations.channel', 'gmail')
        .gte('created_at', from)
        .lte('created_at', `${to}T23:59:59`)
        .order('id', { ascending: true })
      if (department) query = query.eq('conversations.department', department)
      return query
    })

    const counts = [0, 0, 0, 0, 0, 0, 0]
    for (const row of rows) {
      counts[weekdayIndex(row.created_at, tz)]++
    }

    const days = WEEKDAYS.map((label, index) => ({
      day: label.slice(0, 3),
      label,
      count: counts[index],
    }))
    const total = counts.reduce((sum, count) => sum + count, 0)
    return NextResponse.json({ days, total, excluded: false })
  } catch (err) {
    console.error('emails-by-weekday', err)
    return NextResponse.json({ error: 'Could not load email volume' }, { status: 500 })
  }
}

function emptyDays() {
  return WEEKDAYS.map((label) => ({ day: label.slice(0, 3), label, count: 0 }))
}

function weekdayIndex(iso: string, tz: string): number {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(new Date(iso))
    const index = WEEKDAYS.indexOf(name as (typeof WEEKDAYS)[number])
    return index === -1 ? 0 : index
  } catch {
    const utc = new Date(iso).getUTCDay()
    return utc === 0 ? 6 : utc - 1
  }
}

function today(): string { return new Date().toISOString().slice(0, 10) }
function thirtyDaysAgo(): string {
  const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10)
}
