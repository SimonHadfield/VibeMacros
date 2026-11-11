'use client'

import { useState, useMemo } from 'react'
import type { WeightLog, Phase } from '@/lib/pocketbase'

export type TimeRange =
  | 'phase'
  | 'week'
  | 'month'
  | 'three_months'
  | 'six_months'
  | 'year'
  | 'all'

interface WeightChartProps {
  logs: WeightLog[]
  activePhase?: Phase | null
}

const RANGE_LABELS: { id: TimeRange; label: string }[] = [
  { id: 'phase', label: 'Phase' },
  { id: 'week', label: '1W' },
  { id: 'month', label: '1M' },
  { id: 'three_months', label: '3M' },
  { id: 'six_months', label: '6M' },
  { id: 'year', label: '1Y' },
  { id: 'all', label: 'All' },
]

export function WeightChart({ logs, activePhase }: WeightChartProps) {
  const [selectedRange, setSelectedRange] = useState<TimeRange>('phase')

  // Filter logs based on selected time range
  const filteredLogs = useMemo(() => {
    if (!logs || logs.length === 0) return []

    // Sorted chronologically ascending
    const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date))
    if (selectedRange === 'all') return sorted

    const now = new Date()

    if (selectedRange === 'phase') {
      if (activePhase?.start_date) {
        const phaseStart = activePhase.start_date.slice(0, 10)
        const phaseLogs = sorted.filter((l) => l.date.slice(0, 10) >= phaseStart)
        return phaseLogs.length > 0 ? phaseLogs : sorted
      }
      return sorted
    }

    const cutoff = new Date(now)
    if (selectedRange === 'week') cutoff.setDate(cutoff.getDate() - 7)
    else if (selectedRange === 'month') cutoff.setMonth(cutoff.getMonth() - 1)
    else if (selectedRange === 'three_months') cutoff.setMonth(cutoff.getMonth() - 3)
    else if (selectedRange === 'six_months') cutoff.setMonth(cutoff.getMonth() - 6)
    else if (selectedRange === 'year') cutoff.setFullYear(cutoff.getFullYear() - 1)

    const cutoffStr = cutoff.toISOString().slice(0, 10)
    const result = sorted.filter((l) => l.date.slice(0, 10) >= cutoffStr)
    return result.length > 0 ? result : sorted
  }, [logs, selectedRange, activePhase])

  // Chart coordinate mapping
  const chartData = useMemo(() => {
    if (filteredLogs.length === 0) return null

    const weights = filteredLogs.map((l) => l.weight_kg)
    const trendWeights = filteredLogs
      .map((l) => l.trend_weight_kg)
      .filter((w): w is number => typeof w === 'number')

    const allValues = [...weights, ...trendWeights]
    if (activePhase?.goal_weight_kg) {
      allValues.push(activePhase.goal_weight_kg)
    }

    let minVal = Math.min(...allValues)
    let maxVal = Math.max(...allValues)

    // Add padding to y bounds
    const diff = maxVal - minVal
    const yPad = diff === 0 ? 2 : Math.max(0.5, diff * 0.1)
    minVal = Math.floor((minVal - yPad) * 2) / 2
    maxVal = Math.ceil((maxVal + yPad) * 2) / 2

    const width = 360
    const height = 180
    const padding = { top: 20, right: 20, bottom: 25, left: 35 }
    const plotW = width - padding.left - padding.right
    const plotH = height - padding.top - padding.bottom

    const getY = (val: number) => {
      const denom = maxVal - minVal || 1
      return padding.top + plotH - ((val - minVal) / denom) * plotH
    }

    const getX = (idx: number, total: number) => {
      if (total <= 1) return padding.left + plotW / 2
      return padding.left + (idx / (total - 1)) * plotW
    }

    // Scale weight points
    const scalePoints = filteredLogs.map((l, i) => ({
      x: getX(i, filteredLogs.length),
      y: getY(l.weight_kg),
      val: l.weight_kg,
      date: l.date.slice(5, 10),
    }))

    // Trend weight points and SVG path
    const trendPoints = filteredLogs
      .map((l, i) => {
        const tw = l.trend_weight_kg ?? l.weight_kg
        return {
          x: getX(i, filteredLogs.length),
          y: getY(tw),
          val: tw,
        }
      })

    const trendPath =
      trendPoints.length > 1
        ? trendPoints.reduce((acc, pt, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`, '')
        : ''

    // Goal line y coordinate
    const goalY = activePhase?.goal_weight_kg ? getY(activePhase.goal_weight_kg) : null

    // Y-Axis tick values
    const ticks = [minVal, (minVal + maxVal) / 2, maxVal].map((v) => Math.round(v * 10) / 10)

    return {
      width,
      height,
      padding,
      plotW,
      plotH,
      minVal,
      maxVal,
      scalePoints,
      trendPoints,
      trendPath,
      goalY,
      ticks,
      getY,
    }
  }, [filteredLogs, activePhase])

  return (
    <div
      style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
      className="rounded-2xl p-4 sm:p-5 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold">
            Weight Trajectory
          </h3>
          <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
            Scale vs Trend Weight
          </p>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--text-muted)' }} />
            <span>Scale</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-3.5 h-0.5" style={{ backgroundColor: 'var(--accent)' }} />
            <span style={{ color: 'var(--accent)' }} className="font-medium">Trend</span>
          </div>
          {activePhase?.goal_weight_kg && (
            <div className="flex items-center gap-1">
              <span className="w-3 h-0.5 border-t border-dashed border-emerald-400" />
              <span className="text-emerald-400 font-medium">Goal</span>
            </div>
          )}
        </div>
      </div>

      {/* Range filter selector pill buttons */}
      <div className="flex items-center gap-1 overflow-x-auto py-1 scrollbar-none">
        {RANGE_LABELS.map(({ id, label }) => {
          const isSelected = selectedRange === id
          return (
            <button
              key={id}
              onClick={() => setSelectedRange(id)}
              style={
                isSelected
                  ? { backgroundColor: 'var(--accent)', color: '#fff' }
                  : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)' }
              }
              className="rounded-full px-2.5 py-1 text-xs font-semibold shrink-0 transition-colors"
            >
              {label}
            </button>
          )
        })}
      </div>

      {/* SVG Chart */}
      {!chartData || chartData.scalePoints.length === 0 ? (
        <div
          style={{ height: '140px', color: 'var(--text-muted)' }}
          className="flex items-center justify-center text-xs"
        >
          No weight entries recorded for this range
        </div>
      ) : (
        <div className="w-full overflow-hidden flex justify-center">
          <svg
            viewBox={`0 0 ${chartData.width} ${chartData.height}`}
            className="w-full max-w-sm h-auto select-none"
          >
            {/* Grid lines & Y-ticks */}
            {chartData.ticks.map((val) => {
              const y = chartData.getY(val)
              return (
                <g key={val}>
                  <line
                    x1={chartData.padding.left}
                    y1={y}
                    x2={chartData.width - chartData.padding.right}
                    y2={y}
                    stroke="var(--border)"
                    strokeWidth="1"
                    strokeDasharray="2,3"
                  />
                  <text
                    x={chartData.padding.left - 6}
                    y={y + 3}
                    fill="var(--text-muted)"
                    fontSize="9"
                    textAnchor="end"
                  >
                    {val}
                  </text>
                </g>
              )
            })}

            {/* Target Goal Horizontal Dashed Line */}
            {chartData.goalY !== null && (
              <g>
                <line
                  x1={chartData.padding.left}
                  y1={chartData.goalY}
                  x2={chartData.width - chartData.padding.right}
                  y2={chartData.goalY}
                  stroke="#10b981"
                  strokeWidth="1.5"
                  strokeDasharray="4,4"
                />
                <text
                  x={chartData.width - chartData.padding.right}
                  y={chartData.goalY - 4}
                  fill="#10b981"
                  fontSize="9"
                  textAnchor="end"
                  fontWeight="600"
                >
                  Goal {activePhase?.goal_weight_kg}kg
                </text>
              </g>
            )}

            {/* Trend line */}
            {chartData.trendPath && (
              <path
                d={chartData.trendPath}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Raw scale weight points */}
            {chartData.scalePoints.map((pt, i) => (
              <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r={chartData.scalePoints.length === 1 ? '5' : '3'}
                fill="var(--text-muted)"
                opacity="0.8"
              />
            ))}

            {/* Date markers on X-Axis for start, mid, end */}
            {chartData.scalePoints.length > 0 && (
              <g fill="var(--text-muted)" fontSize="9">
                <text x={chartData.scalePoints[0].x} y={chartData.height - 6} textAnchor="start">
                  {chartData.scalePoints[0].date}
                </text>
                {chartData.scalePoints.length > 2 && (
                  <text
                    x={chartData.scalePoints[Math.floor(chartData.scalePoints.length / 2)].x}
                    y={chartData.height - 6}
                    textAnchor="middle"
                  >
                    {chartData.scalePoints[Math.floor(chartData.scalePoints.length / 2)].date}
                  </text>
                )}
                {chartData.scalePoints.length > 1 && (
                  <text
                    x={chartData.scalePoints[chartData.scalePoints.length - 1].x}
                    y={chartData.height - 6}
                    textAnchor="end"
                  >
                    {chartData.scalePoints[chartData.scalePoints.length - 1].date}
                  </text>
                )}
              </g>
            )}
          </svg>
        </div>
      )}
    </div>
  )
}
