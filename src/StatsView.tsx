import { useMemo, useState } from 'react'
import { BarChart3, Binoculars, Bird, CalendarRange, ChevronDown, Footprints, List, MapPin } from 'lucide-react'
import type { Observation } from './model'
import { availableStatsYears, buildStatistics, rankedBy, type StatsMetric, type StatsPeriod, type StatsRankRow, type TrendPoint } from './stats'
import './stats.css'

const formatter = new Intl.NumberFormat()
const countText = (amount: number) => formatter.format(amount)
const metricName = (metric: StatsMetric) => metric === 'sightings' ? 'Sightings' : 'Individuals'
const metricUnit = (metric: StatsMetric, count: number) => count === 1 ? (metric === 'sightings' ? 'sighting' : 'individual') : metricName(metric).toLowerCase()

function ActivityChart({ chart, metric }: { chart: readonly TrendPoint[]; metric: StatsMetric }) {
  const max = Math.max(0, ...chart.map(point => point[metric]))
  const magnitude = max > 4 ? 10 ** Math.floor(Math.log10(max)) : 1
  const axisTop = Math.max(1, Math.ceil(max / magnitude) * magnitude)
  const isMonthly = chart.length === 12 && chart.every(point => /^[A-Za-z]{3}$/.test(point.shortLabel))
  return <section className="stats-panel stats-trend" aria-labelledby="trend-title">
    <div className="stats-panel-head"><div><span className="eyebrow">OVER TIME</span><h2 id="trend-title">Field activity</h2></div><span className="stats-legend">{metricName(metric)}</span></div>
    <div className="stats-chart-scroll" aria-hidden="true">
      <div className={`stats-chart ${isMonthly ? 'stats-chart-monthly' : 'stats-chart-years'}`}>
        <div className="stats-axis"><span>{countText(axisTop)}</span><span>0</span></div>
        <div className="stats-chart-stack">
          <div className="stats-chart-grid" />
          <div className="stats-columns" style={{ gridTemplateColumns: `repeat(${chart.length}, minmax(0, 1fr))` }}>
            {chart.map(point => <div className="stats-column" key={point.id} title={`${point.label}: ${countText(point[metric])} ${metricUnit(metric, point[metric])}`}>
              <div className="stats-bar-track"><div className="stats-bar" style={{ height: `${point[metric] / axisTop * 100}%` }} /></div>
              <span>{point.shortLabel}</span>
            </div>)}
          </div>
        </div>
      </div>
    </div>
    <details className="stats-table-wrap"><summary><List size={16} aria-hidden /> View chart data <ChevronDown size={15} aria-hidden /></summary>
      <table className="stats-table"><caption>Field activity for the selected period</caption>
        <thead><tr><th scope="col">Period</th><th scope="col">Sightings</th><th scope="col">Individuals</th></tr></thead>
        <tbody>{chart.map(point => <tr key={point.id}><th scope="row">{point.label}</th><td>{countText(point.sightings)}</td><td>{countText(point.individuals)}</td></tr>)}</tbody>
      </table>
    </details>
  </section>
}

function Rankings({ mode, rows, metric, unnamed = 0 }: { mode: 'species' | 'places'; rows: readonly StatsRankRow[]; metric: StatsMetric; unnamed?: number }) {
  const [expanded, setExpanded] = useState(false)
  const sorted = useMemo(() => rankedBy(rows, metric), [rows, metric])
  const limit = 6
  const shown = expanded ? sorted : sorted.slice(0, limit)
  const max = sorted[0]?.[metric] || 1
  const id = `stats-${mode}-title`
  return <section className={`stats-panel stats-ranking stats-ranking-${mode}`} aria-labelledby={id}>
    <div className="stats-panel-head"><div><span className="eyebrow">{mode === 'species' ? 'IN YOUR JOURNAL' : 'WHERE YOU OBSERVED'}</span>
      <h2 id={id}>{mode === 'species' ? 'Top species' : 'Top places'}</h2></div>
      {mode === 'species' ? <Bird size={21} aria-hidden /> : <MapPin size={21} aria-hidden />}
    </div>
    {shown.length > 0 ? <ol className="stats-ranked-list">
      {shown.map(row => <li key={row.key}>
        <div className="stats-rank-row"><span><strong>{row.label}</strong>{row.detail && <i>{row.detail}</i>}</span>
          <span className="stats-rank-counts"><strong>{countText(row[metric])}</strong> <small>{metricUnit(metric, row[metric])}</small>
            <small>{metric === 'sightings' ? `${countText(row.individuals)} ${metricUnit('individuals', row.individuals)}` : `${countText(row.sightings)} ${metricUnit('sightings', row.sightings)}`}</small></span></div>
        <div className="stats-rank-track" aria-hidden="true"><span style={{ width: `${row[metric] / max * 100}%` }} /></div>
      </li>)}
    </ol> : <p className="stats-no-places">No named places for this period. Add a place name to an observation to see it here.</p>}
    {mode === 'places' && unnamed > 0 && <p className="stats-omitted">{countText(unnamed)} {unnamed === 1 ? 'sighting has' : 'sightings have'} no place name and {unnamed === 1 ? 'is' : 'are'} not ranked.</p>}
    {sorted.length > limit && <button type="button" className="plain-button stats-more" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Show fewer' : `Show all ${countText(sorted.length)} ${mode}`} <ChevronDown size={15} aria-hidden />
    </button>}
  </section>
}

export default function StatsView({ observations }: { observations: readonly Observation[] }) {
  const [period, setPeriod] = useState<StatsPeriod>('all')
  const [metric, setMetric] = useState<StatsMetric>('sightings')
  const years = useMemo(() => availableStatsYears(observations), [observations])
  const figures = useMemo(() => buildStatistics(observations, period), [observations, period])
  const choices = period === 'all' || years.includes(period) ? years : [...years, period].sort((a, b) => b - a)
  const customZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const hasAny = years.length > 0
  return <section className="stats-view" aria-labelledby="stats-title">
    <header className="stats-header">
      <div><span className="eyebrow"><BarChart3 size={16} aria-hidden /> JOURNAL INSIGHTS</span>
        <h1 id="stats-title">Patterns in your path.</h1><p>See what you notice, when you go, and where you return.</p></div>
      <label className="stats-period"><CalendarRange size={17} aria-hidden /><span className="sr-only">Reporting period</span>
        <select value={period} onChange={event => setPeriod(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
          <option value="all">All time</option>{choices.map(year => <option key={year} value={year}>{year}</option>)}
        </select>
      </label>
    </header>
    <div className="stats-overview" aria-label="Current period totals">
      {[
        { title: 'Sightings', detail: 'Journal entries', value: figures.sightings, Icon: Binoculars, tone: 'fern' },
        { title: 'Species & taxa', detail: 'Known aliases combined', value: figures.species.length, Icon: Bird, tone: 'moss' },
        { title: 'Individuals', detail: 'Sum of entry counts', value: figures.individuals, Icon: Footprints, tone: 'sun' },
        { title: 'Named places', detail: 'Distinct place names', value: figures.places.length, Icon: MapPin, tone: 'fern' },
      ].map(({ title, detail, value, Icon, tone }) => <article className="stats-summary" key={title}><span className={`stats-summary-icon ${tone}`}><Icon size={19} aria-hidden /></span>
        <div><h2>{title}</h2><strong>{countText(value)}</strong><small>{detail}</small></div></article>)}
    </div>
    {figures.sightings > 0 ? <>
      <div className="stats-display"><span>Show charts and ranks by</span><div className="stats-metric" role="group" aria-label="Chart and ranking metric">
        {(['sightings', 'individuals'] as const).map(key => <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>{metricName(key)}</button>)}
      </div></div>
      <ActivityChart chart={figures.chart} metric={metric} />
      <div className="stats-lower"><Rankings key={`species-${period}`} mode="species" rows={figures.species} metric={metric} />
        <Rankings key={`places-${period}`} mode="places" rows={figures.places} metric={metric} unnamed={figures.unnamedPlaces} /></div>
    </> : <div className="stats-empty"><span><BarChart3 size={28} aria-hidden /></span>
      <h2>{hasAny ? 'No sightings in this year.' : 'Patterns start with one sighting.'}</h2>
      <p>{hasAny ? 'Choose another year or return to your full field journal.' : 'Add a real observation and TrailNote will start showing your activity, frequently seen species, and places.'}</p>
      {hasAny ? <button type="button" className="secondary" onClick={() => setPeriod('all')}>View all time</button> : <a className="secondary" href="#journal">Open journal</a>}
    </div>}
    <p className="stats-method">Calendar periods use your device’s time zone{customZone ? ` (${customZone.replaceAll('_', ' ')})` : ''}. Sample records are excluded. Individuals adds the count from each entry; it is not a count of distinct animals.
      {figures.invalidDates > 0 && ` ${countText(figures.invalidDates)} ${figures.invalidDates === 1 ? 'entry was' : 'entries were'} skipped because the observation date could not be read.`}</p>
  </section>
}
