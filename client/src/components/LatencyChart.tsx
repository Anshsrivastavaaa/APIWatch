import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Check } from '../api'

export function chartPoints(checks: Check[]) {
  return checks.slice().reverse().map(check => ({
    time: new Date(check.checkedAt).toLocaleTimeString([], { hour12: false }),
    ms: check.httpStatus === null || check.reason === 'TIMEOUT' ? null : check.latencyMs,
  }))
}

export default function LatencyChart({ checks }: { checks: Check[] }) {
  const data = chartPoints(checks)
  const missing = data.filter(row => row.ms === null).length
  return <section className="panel latency">
    <div className="row"><h2>Response time</h2><span className="text-sm">{checks.length} checks</span></div>
    <div className="chart" aria-label="Response time in milliseconds">
      {data.some(row => row.ms !== null) ? <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={data} margin={{ top: 10, right: 18, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#303744" strokeDasharray="3 4" />
          <XAxis dataKey="time" tickLine={false} axisLine={false} minTickGap={25} stroke="#a6b0c3" fontSize={11} />
          <YAxis tickLine={false} axisLine={false} width={52} unit=" ms" allowDecimals={false} stroke="#a6b0c3" fontSize={11} />
          <Tooltip contentStyle={{ background: '#171c24', borderColor: '#394153', borderRadius: '8px' }} />
          <Line type="linear" dataKey="ms" name="Duration" unit=" ms" connectNulls={false}
            stroke="#689dff" strokeWidth={2.5} dot={{ r: data.length > 30 ? 1 : 3, fill: '#689dff' }}
            isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer> : <span>{checks.length ? 'No HTTP responses' : 'No checks yet'}</span>}
    </div>
    {missing > 0 && <small>{missing} missing {missing === 1 ? 'response' : 'responses'} · gaps in the chart</small>}
  </section>
}
