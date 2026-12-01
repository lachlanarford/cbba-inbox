import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAll, fetchAllByIds } from '@/lib/reporting/fetch-all'

export const maxDuration = 60

interface ConversationRow {
  id: string
  status: string
  created_at: string
}

const EMPTY = { total: 0, closed: 0, closedRate: 0, avgResponseHours: null, avgRating: null, appInitiated: 0 }

export async function GET(request: Request) {
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? thirtyDaysAgo()
  const to = url.searchParams.get('to') ?? today()
  const channel = url.searchParams.get('channel') ?? ''
  const department = url.searchParams.get('department') ?? ''

  const supabase = createServiceClient()

  try {
    const conversations = await fetchAll<ConversationRow>(() => {
      let convQuery = supabase
        .from('conversations')
        .select('id, status, created_at')
        .gte('created_at', from)
        .lte('created_at', to + 'T23:59:59')
        .order('id', { ascending: true })
      if (channel) convQuery = convQuery.eq('channel', channel)
      if (department) convQuery = convQuery.eq('department', department)
      return convQuery
    })

    const total = conversations.length
    const closed = conversations.filter((c) => c.status === 'closed').length
    const closedRate = total > 0 ? Math.round((closed / total) * 100) : 0

    let avgResponseHours: number | null = null
    const ids = conversations.map((c) => c.id)

    if (ids.length) {
      const firstReplies = await fetchAllByIds<{ conversation_id: string; created_at: string }>(ids, (chunk) =>
        supabase
          .from('messages')
          .select('conversation_id, created_at')
          .in('conversation_id', chunk)
          .in('sender_type', ['staff', 'ai'])
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      )

      const firstReplyMap = new Map<string, string>()
      for (const msg of firstReplies) {
        if (!firstReplyMap.has(msg.conversation_id)) {
          firstReplyMap.set(msg.conversation_id, msg.created_at)
        }
      }

      const responseTimes: number[] = []
      for (const conv of conversations) {
        const replyAt = firstReplyMap.get(conv.id)
        if (!replyAt) continue
        const hours = (Date.parse(replyAt) - Date.parse(conv.created_at)) / 3_600_000
        if (hours >= 0) responseTimes.push(hours)
      }

      if (responseTimes.length > 0) {
        avgResponseHours =
          Math.round((responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) * 10) / 10
      }
    }

    let avgRating: number | null = null
    if (ids.length) {
      const feedback = await fetchAllByIds<{ rating: number | null }>(ids, (chunk) =>
        supabase
          .from('feedback_requests')
          .select('rating')
          .in('conversation_id', chunk)
          .not('rating', 'is', null)
          .order('id', { ascending: true })
      )

      const ratings = feedback.map((f) => f.rating).filter((rating): rating is number => rating != null)
      if (ratings.length > 0) {
        avgRating = Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
      }
    }

    let appInitiated = 0
    if (ids.length) {
      const allFirstMsgs = await fetchAllByIds<{ conversation_id: string; sender_type: string; created_at: string }>(ids, (chunk) =>
        supabase
          .from('messages')
          .select('conversation_id, sender_type, created_at')
          .in('conversation_id', chunk)
          .eq('is_internal_note', false)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      )

      const firstMsgBySender = new Map<string, string>()
      for (const m of allFirstMsgs) {
        if (!firstMsgBySender.has(m.conversation_id)) {
          firstMsgBySender.set(m.conversation_id, m.sender_type)
        }
      }
      appInitiated = Array.from(firstMsgBySender.values()).filter((t) => t === 'staff').length
    }

    return NextResponse.json({ total, closed, closedRate, avgResponseHours, avgRating, appInitiated })
  } catch (err) {
    console.error('reporting summary', err)
    return NextResponse.json(EMPTY, { status: 500 })
  }
}

function today(): string { return new Date().toISOString().slice(0, 10) }
function thirtyDaysAgo(): string {
  const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10)
}
