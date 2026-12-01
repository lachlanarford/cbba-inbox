'use client'

import { useEffect, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts'
import { buildParams, readReport, type ReportFilters } from './DateRangeFilter'

interface WeekdayPoint {
  day: string
  label: string
  count: number
}

interface WeekdayData {
  days: WeekdayPoint[]
  total: number
  excluded: boolean
}

export default function EmailsByWeekdayCard({ filters }: { filters: ReportFilters }) {
  const [data, setData] = useState<WeekdayData | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setLoading(true)
    setFailed(false)
    const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Australia/Sydney'
    fetch(`/api/reporting/emails-by-weekday?${buildParams(filters)}&tz=${encodeURIComponent(tz)}`)
      .then((r) => readReport<WeekdayData>(r))
      .then((d) => { setData(d); setLoading(false) })
      .catch(() => { setFailed(true); setLoading(false) })
  }, [filters])

  const days = data?.days ?? []
  const maxCount = days.reduce((max, point) => Math.max(max, point.count), 0)

  return (
    <div className="bg-cbba-navy-light rounded-xl p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Emails by Weekday</h3>
          <p className="text-xs text-gray-500 mt-0.5">Inbound Gmail messages by day of week (local time)</p>
        </div>
        {data && !data.excluded && !failed && (
          <span className="text-2xl font-bold text-[#FBB33F]">{data.total}</span>
        )}
      </div>
      {loading ? (
        <div className="h-48 flex items-center justify-center text-xs text-gray-600">Loading...</div>
      ) : failed ? (
        <div className="h-48 flex items-center justify-center text-xs text-gray-600">Could not load this chart</div>
      ) : data?.excluded ? (
        <div className="h-48 flex items-center justify-center text-xs text-gray-600 text-center px-6">
          This chart counts Gmail. Set the channel filter to All channels or Gmail.
        </div>
      ) : maxCount === 0 ? (
        <div className="h-48 flex items-center justify-center text-xs text-gray-600">No data for this period</div>
      ) : (
        <ResponsiveContainer width="100%" height={192}>
          <BarChart data={days} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#6b7280' }} interval={0} />
            <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: '#21222C', border: '1px solid #ffffff20', borderRadius: 8 }}
              itemStyle={{ fontSize: 11 }}
              cursor={{ fill: '#ffffff08' }}
              formatter={(value) => [value, 'Emails']}
            />
            <Bar dataKey="count" radius={[3, 3, 0, 0]}>
              {days.map((entry) => (
                <Cell
                  key={entry.day}
                  fill={entry.count === maxCount ? '#FBB33F' : '#604484'}
                  fillOpacity={entry.count === maxCount ? 1 : 0.6}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}
