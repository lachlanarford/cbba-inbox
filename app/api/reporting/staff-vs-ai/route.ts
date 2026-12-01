import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAll, fetchAllByIds } from '@/lib/reporting/fetch-all'

export const maxDuration = 60

const EMPTY = [{ name: 'Staff', value: 0 }, { name: 'AI', value: 0 }]

export async function GET(request: Request) {
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? thirtyDaysAgo()
  const to = url.searchParams.get('to') ?? today()
  const channel = url.searchParams.get('channel') ?? ''
  const department = url.searchParams.get('department') ?? ''

  const supabase = createServiceClient()

  try {
    let messages: { sender_type: string }[]

    if (channel || department) {
      const convs = await fetchAll<{ id: string }>(() => {
        let convQuery = supabase
          .from('conversations')
          .select('id')
          .gte('created_at', from)
          .lte('created_at', to + 'T23:59:59')
          .order('id', { ascending: true })
        if (channel) convQuery = convQuery.eq('channel', channel)
        if (department) convQuery = convQuery.eq('department', department)
        return convQuery
      })
      const ids = convs.map((c) => c.id)
      if (!ids.length) return NextResponse.json(EMPTY)
      messages = await fetchAllByIds(ids, (chunk) =>
        supabase
          .from('messages')
          .select('sender_type')
          .gte('created_at', from)
          .lte('created_at', to + 'T23:59:59')
          .in('sender_type', ['staff', 'ai'])
          .in('conversation_id', chunk)
          .order('id', { ascending: true })
      )
    } else {
      messages = await fetchAll(() =>
        supabase
          .from('messages')
          .select('sender_type')
          .gte('created_at', from)
          .lte('created_at', to + 'T23:59:59')
          .in('sender_type', ['staff', 'ai'])
          .order('id', { ascending: true })
      )
    }

    const counts = { staff: 0, ai: 0 }
    for (const msg of messages) {
      if (msg.sender_type === 'staff') counts.staff++
      else if (msg.sender_type === 'ai') counts.ai++
    }

    return NextResponse.json([
      { name: 'Staff', value: counts.staff },
      { name: 'AI', value: counts.ai },
    ])
  } catch (err) {
    console.error('staff-vs-ai', err)
    return NextResponse.json({ error: 'Could not load staff vs AI' }, { status: 500 })
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}
function thirtyDaysAgo(): string {
  const d = new Date()
  d.setDate(d.getDate() - 30)
  return d.toISOString().slice(0, 10)
}
