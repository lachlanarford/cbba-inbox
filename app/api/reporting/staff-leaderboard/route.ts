import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAll, fetchAllByIds } from '@/lib/reporting/fetch-all'

export const maxDuration = 60

interface ConversationRow {
  id: string
  status: string
  created_at: string
}

interface StaffMessage {
  sender_id: string | null
  conversation_id: string
  created_at: string
}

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

    const convIds = conversations.map((c) => c.id)

    const messages = convIds.length
      ? await fetchAllByIds<StaffMessage>(convIds, (chunk) =>
          supabase
            .from('messages')
            .select('sender_id, conversation_id, created_at')
            .in('conversation_id', chunk)
            .eq('sender_type', 'staff')
            .eq('is_internal_note', false)
            .not('sender_id', 'is', null)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
        )
      : []

    const { data: users } = await supabase
      .from('users')
      .select('id, full_name, avatar_url')
      .eq('is_active', true)

    const userMap = new Map((users ?? []).map((u) => [u.id, u]))

    const replyCountByConv = new Map<string, Map<string, number>>()
    const firstResponderByConv = new Map<string, string>()
    const replyCountByUser = new Map<string, number>()

    for (const msg of messages) {
      if (!msg.sender_id) continue
      replyCountByUser.set(msg.sender_id, (replyCountByUser.get(msg.sender_id) ?? 0) + 1)

      let perUser = replyCountByConv.get(msg.conversation_id)
      if (!perUser) {
        perUser = new Map()
        replyCountByConv.set(msg.conversation_id, perUser)
      }
      perUser.set(msg.sender_id, (perUser.get(msg.sender_id) ?? 0) + 1)

      if (!firstResponderByConv.has(msg.conversation_id)) {
        firstResponderByConv.set(msg.conversation_id, msg.sender_id)
      }
    }

    const primaryResponder = (conversationId: string): string | null => {
      const perUser = replyCountByConv.get(conversationId)
      if (!perUser || perUser.size === 0) return null
      let bestId: string | null = null
      let bestCount = -1
      for (const [userId, count] of Array.from(perUser.entries())) {
        if (count > bestCount) {
          bestCount = count
          bestId = userId
        } else if (count === bestCount && firstResponderByConv.get(conversationId) === userId) {
          bestId = userId
        }
      }
      return bestId ?? firstResponderByConv.get(conversationId) ?? null
    }

    const stats = new Map<string, { total: number; closed: number; messages: number }>()

    for (const conv of conversations) {
      const responderId = primaryResponder(conv.id)
      if (!responderId) continue
      const s = stats.get(responderId) ?? { total: 0, closed: 0, messages: 0 }
      s.total++
      if (conv.status === 'closed') s.closed++
      stats.set(responderId, s)
    }

    for (const [userId, count] of Array.from(replyCountByUser.entries())) {
      const s = stats.get(userId) ?? { total: 0, closed: 0, messages: 0 }
      s.messages = count
      stats.set(userId, s)
    }

    const chatSessions = await fetchAll<{ user_id: string; started_at: string; ended_at: string | null }>(() =>
      supabase
        .from('live_chat_sessions')
        .select('user_id, started_at, ended_at')
        .gte('started_at', from)
        .lte('started_at', to + 'T23:59:59')
        .order('id', { ascending: true })
    )

    const chatMinutes = new Map<string, number>()
    for (const s of chatSessions) {
      const end = s.ended_at ? new Date(s.ended_at) : new Date()
      const mins = Math.max(0, (end.getTime() - new Date(s.started_at).getTime()) / 60000)
      chatMinutes.set(s.user_id, (chatMinutes.get(s.user_id) ?? 0) + mins)
    }

    for (const userId of Array.from(chatMinutes.keys())) {
      if (!stats.has(userId)) {
        stats.set(userId, { total: 0, closed: 0, messages: 0 })
      }
    }

    const result = Array.from(stats.entries())
      .map(([id, s]) => ({
        id,
        name: userMap.get(id)?.full_name ?? 'Unknown',
        avatar_url: userMap.get(id)?.avatar_url ?? null,
        total: s.total,
        closed: s.closed,
        messages: s.messages,
        chatMins: Math.round(chatMinutes.get(id) ?? 0),
      }))
      .filter((r) => r.total > 0 || r.messages > 0 || r.chatMins > 0)
      .sort((a, b) => b.total - a.total || b.messages - a.messages)

    return NextResponse.json(result)
  } catch (err) {
    console.error('staff-leaderboard', err)
    return NextResponse.json({ error: 'Could not load leaderboard' }, { status: 500 })
  }
}

function today(): string { return new Date().toISOString().slice(0, 10) }
function thirtyDaysAgo(): string {
  const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10)
}
