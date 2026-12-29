import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';
import { axisLabel, axisTicks, dayLabel, type DayCount } from './chartMath';

type Kind = 'bar' | 'line';

// Both pass the colour-blind and contrast checks in light and dark (index.css).
const SENT = 'hsl(var(--chart-sent))';
const FAILED = 'hsl(var(--chart-failed))';
const SURFACE = 'hsl(var(--card))';

const HEIGHT = 200;
const TOP = 10;
const BASELINE = HEIGHT - 24;
const LEFT = 36;
const GAP = 2;
const TIP = 144;

/** A bar standing on a flat base with a rounded top. */
function bar(x: number, top: number, width: number, bottom: number) {
  const r = Math.min(4, bottom - top, width / 2);
  return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${bottom}Z`;
}

const describe = (d: DayCount) => `${dayLabel(d.date, true)}: ${d.sent} sent, ${d.failed} failed`;

function Plot({ days, kind, width }: { days: DayCount[]; kind: Kind; width: number }) {
  const [active, setActive] = useState<number | null>(null);
  const last = days.length - 1;
  const ticks = axisTicks(Math.max(...days.map((d) => (kind === 'bar' ? d.sent + d.failed : Math.max(d.sent, d.failed)))));
  const band = (width - LEFT) / days.length;
  const center = (i: number) => LEFT + band * (i + 0.5);
  const y = (n: number) => BASELINE - (n / ticks[ticks.length - 1]) * (BASELINE - TOP);
  const barWidth = Math.min(24, band * 0.6);
  const series = days.some((d) => d.failed > 0) ? (['failed', 'sent'] as const) : (['sent'] as const);

  // The nearest day answers, so nobody has to land on a thin bar or a dot.
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setActive(Math.min(last, Math.max(0, Math.floor((x - LEFT) / band))));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const from = active ?? last;
    const to = { ArrowLeft: Math.max(0, from - 1), ArrowRight: Math.min(last, from + 1), Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setActive(to);
  };

  const shown = active === null ? null : days[active];
  // Beside the day, on the side with room, so it never covers what it describes.
  const tipLeft = active === null ? 0 : active <= last / 2 ? center(active) + band / 2 : center(active) - band / 2 - TIP;

  return (
    <div
      className="relative touch-pan-y rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height: HEIGHT }}
      tabIndex={0}
      role="slider"
      aria-label="Emails per day, last 7 days"
      aria-valuemin={1}
      aria-valuemax={days.length}
      aria-valuenow={(active ?? last) + 1}
      aria-valuetext={describe(shown ?? days[last])}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null); }}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setActive((a) => a ?? last); }}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      <svg width={width} height={HEIGHT} aria-hidden="true" className="block select-none text-xs">
        {active !== null && kind === 'bar' && (
          <rect x={LEFT + band * active} y={TOP} width={band} height={BASELINE - TOP} rx={6} fill="hsl(var(--muted))" />
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={width} y1={y(t)} y2={y(t)} stroke="hsl(var(--border))" />
            <text x={LEFT - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground tabular-nums">{axisLabel(t)}</text>
          </g>
        ))}
        {days.map((d, i) => (
          <text key={d.date} x={center(i)} y={HEIGHT - 6} textAnchor="middle" className={i === active ? 'fill-foreground' : 'fill-muted-foreground'}>
            {i === last ? 'Today' : dayLabel(d.date)}
          </text>
        ))}

        {kind === 'bar' && days.map((d, i) => {
          const x = center(i) - barWidth / 2;
          // Anything above zero stays visible, however small next to a busy day.
          const sentTop = d.sent ? Math.min(y(d.sent), BASELINE - 2) : BASELINE;
          const failedBottom = d.sent ? sentTop - GAP : BASELINE;
          const failedTop = Math.min(y(d.sent + d.failed), failedBottom - 2);
          return (
            <g key={d.date} className="chart-bar" style={{ '--i': i } as CSSProperties}>
              {d.sent > 0 && (d.failed > 0
                ? <rect x={x} y={sentTop} width={barWidth} height={BASELINE - sentTop} fill={SENT} />
                : <path d={bar(x, sentTop, barWidth, BASELINE)} fill={SENT} />)}
              {d.failed > 0 && <path d={bar(x, failedTop, barWidth, failedBottom)} fill={FAILED} />}
            </g>
          );
        })}

        {kind === 'line' && active !== null && (
          <line x1={center(active)} x2={center(active)} y1={TOP} y2={BASELINE} stroke="hsl(var(--muted-foreground))" />
        )}
        {kind === 'line' && series.map((key) => {
          const color = key === 'sent' ? SENT : FAILED;
          return (
            <g key={key}>
              <path
                d={days.map((d, i) => `${i ? 'L' : 'M'}${center(i)},${y(d[key])}`).join('')}
                className="chart-line" pathLength={1} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
              />
              {days.map((d, i) => (
                <circle key={d.date} cx={center(i)} cy={y(d[key])} r={i === active ? 6 : 5} fill={color} stroke={SURFACE} strokeWidth={2} />
              ))}
            </g>
          );
        })}
      </svg>

      {shown && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-control border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg"
          style={{ width: TIP, left: Math.min(width - TIP, Math.max(0, tipLeft)) }}
        >
          <p className="mb-1 text-muted-foreground">{dayLabel(shown.date, true)}</p>
          {([['Sent', shown.sent, SENT], ['Failed', shown.failed, FAILED]] as const).map(([label, value, color]) => (
            <p key={label} className="flex items-center gap-2">
              <span className="h-0.5 w-3 rounded-full" style={{ background: color }} />
              <span className="font-semibold tabular-nums">{value.toLocaleString()}</span>
              <span className="text-muted-foreground">{label}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

const VIEWS: { id: Kind | 'table'; label: string }[] = [
  { id: 'bar', label: 'Bars' },
  { id: 'line', label: 'Line' },
  { id: 'table', label: 'Table' },
];

/** Emails sent and failed on each of the last 7 days: bars, a line, or a table. */
export function WeekChart({ days, kind, onKindChange }: { days: DayCount[]; kind: Kind; onKindChange: (kind: Kind) => void }) {
  const [asTable, setAsTable] = useState(false);
  const [width, setWidth] = useState(0);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!frame.current) return;
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watcher.observe(frame.current);
    return () => watcher.disconnect();
  }, []);

  const view = asTable ? 'table' : kind;
  const sent = days.reduce((n, d) => n + d.sent, 0);
  const failed = days.reduce((n, d) => n + d.failed, 0);
  const totals = [{ label: 'sent', n: sent, color: SENT }, ...(failed ? [{ label: 'failed', n: failed, color: FAILED }] : [])];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        {/* The totals double as the legend. */}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {totals.map((t) => (
            <span key={t.label} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('rounded-sm', view === 'line' ? 'h-0.5 w-3' : 'h-2.5 w-2.5')} style={{ background: t.color }} />
              <span><span className="font-semibold text-foreground">{t.n.toLocaleString()}</span> {t.label}</span>
            </span>
          ))}
        </p>
        <div role="group" aria-label="Show as" className="inline-flex rounded-full bg-muted p-1 text-xs">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => {
                setAsTable(v.id === 'table');
                if (v.id !== 'table' && v.id !== kind) onKindChange(v.id);
              }}
              className={cn(
                'h-9 rounded-full px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-7',
                view === v.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={frame}>
        {asTable ? (
          <table className="w-full text-sm">
            <caption className="sr-only">Emails sent and failed per day, last 7 days</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="pb-2 text-left font-medium">Day</th>
                <th scope="col" className="pb-2 text-right font-medium">Sent</th>
                <th scope="col" className="pb-2 text-right font-medium">Failed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...days].reverse().map((d) => (
                <tr key={d.date}>
                  <th scope="row" className="py-2 text-left font-normal text-foreground">{dayLabel(d.date, true)}</th>
                  <td className="py-2 text-right tabular-nums">{d.sent.toLocaleString()}</td>
                  <td className="py-2 text-right tabular-nums">{d.failed.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          width > 0 && <Plot days={days} kind={kind} width={width} />
        )}
      </div>
    </div>
  );
}
