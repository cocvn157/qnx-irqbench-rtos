import type { ComparisonResult } from '../engine/types';

interface ApsWindowGanttProps {
  result: ComparisonResult;
}

const PARTITION_COLORS: Record<number, string> = {
  0: '#0F766E',
  1: '#334155',
  2: '#D97706'
};

export function ApsWindowGantt({ result }: ApsWindowGanttProps) {
  const { aps, config } = result;
  const slots = aps.windowSlots;

  const width = 840;
  const height = 166;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const colW = plotW / slots.length;

  return (
    <section className="panel" aria-label="100 ms APS partition sliding window">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">
            {config.windowMs} ms APS sliding partition window
          </h2>
          <p className="panel-subtitle">
            40 × 2.5 ms slices · Policy: SCHED_APS_BNKR_{config.bankruptcyPolicy}
            {aps.watchdogHaltedAtUs !== null
              ? ` · Watchdog arrest at ${(aps.watchdogHaltedAtUs / 1000).toFixed(1)} ms`
              : ''}
          </p>
        </div>

        <div className="legend-inline">
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#0F766E' }} />
            <span>Safety-IST</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#334155' }} />
            <span>Sensor-Fusion</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#D97706' }} />
            <span>Telemetry-Log</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#E2E8F0' }} />
            <span>Idle</span>
          </span>
          {aps.watchdogHaltedAtUs !== null && (
            <span className="legend-item">
              <span className="legend-swatch" style={{ backgroundColor: '#DC2626' }} />
              <span>Watchdog halt</span>
            </span>
          )}
        </div>
      </div>

      <div className="panel-body">
        <div className="svg-chart-wrap">
          <svg
            className="svg-chart"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="100 ms APS sliding window CPU budget Gantt"
          >
            <rect
              x={padLeft}
              y={padTop}
              width={plotW}
              height={plotH}
              fill="#F8FAFC"
              stroke="rgba(15, 23, 42, 0.08)"
            />

            {[0, 50, 100].map((pct) => {
              const y = padTop + plotH - (pct / 100) * plotH;
              return (
                <text
                  key={pct}
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#64748B"
                  className="mono tabular"
                >
                  {pct}%
                </text>
              );
            })}

            {slots.map((slot) => {
              const x = padLeft + slot.slotIndex * colW + 1;
              const w = Math.max(2, colW - 2);
              const total = slot.durationUs;

              const hSafety = (slot.safetyUs / total) * plotH;
              const hSensor = (slot.sensorUs / total) * plotH;
              const hTel = (slot.telemetryUs / total) * plotH;
              const hIdle = (slot.idleUs / total) * plotH;
              const hHalt = (slot.haltUs / total) * plotH;

              const ySafety = padTop + plotH - hSafety;
              const ySensor = ySafety - hSensor;
              const yTel = ySensor - hTel;
              const yIdle = yTel - hIdle;
              const yHalt = yIdle - hHalt;

              return (
                <g key={slot.slotIndex}>
                  {hSafety > 0 && (
                    <rect x={x} y={ySafety} width={w} height={hSafety} fill="#0F766E" />
                  )}
                  {hSensor > 0 && (
                    <rect x={x} y={ySensor} width={w} height={hSensor} fill="#334155" />
                  )}
                  {hTel > 0 && (
                    <rect x={x} y={yTel} width={w} height={hTel} fill="#D97706" />
                  )}
                  {hIdle > 0 && (
                    <rect x={x} y={yIdle} width={w} height={hIdle} fill="#E2E8F0" />
                  )}
                  {hHalt > 0 && (
                    <rect
                      x={x}
                      y={yHalt}
                      width={w}
                      height={hHalt}
                      fill="#DC2626"
                      fillOpacity="0.82"
                    />
                  )}

                  {/* Critical-time borrowing tick */}
                  {slot.criticalBorrowedUs > 0 && !slot.bankruptcyEvent && (
                    <rect
                      x={x + w * 0.2}
                      y={padTop - 8}
                      width={Math.max(2, w * 0.6)}
                      height={5}
                      rx="1"
                      fill="#D97706"
                    />
                  )}

                  {/* APS bankruptcy marker */}
                  {slot.bankruptcyEvent && (
                    <g>
                      <line
                        x1={x + w / 2}
                        x2={x + w / 2}
                        y1={padTop - 16}
                        y2={padTop + plotH}
                        stroke="#DC2626"
                        strokeWidth="1.5"
                      />
                      <circle cx={x + w / 2} cy={padTop - 11} r="4" fill="#DC2626" />
                      <text
                        x={Math.min(padLeft + plotW - 76, x + w / 2 + 8)}
                        y={padTop - 7}
                        fontSize="11"
                        fontWeight="600"
                        fill="#B91C1C"
                        className="mono"
                      >
                        Bankruptcy
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Time axis ticks */}
            {[0, 20, 40, 60, 80, 100].map((ms) => {
              const x = padLeft + (ms / 100) * plotW;
              return (
                <text
                  key={ms}
                  x={x}
                  y={padTop + plotH + 18}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#64748B"
                  className="mono tabular"
                >
                  {ms} ms
                </text>
              );
            })}
          </svg>
        </div>

        {/* Exact partition budget conservation bars */}
        <div className="partition-meters">
          {aps.partitions.map((p) => {
            const fillPct = Math.min(100, (p.usedUs / aps.totalWindowUs) * 100);
            const color = PARTITION_COLORS[p.id] ?? '#334155';
            return (
              <div key={p.id} className="partition-card">
                <div className="partition-head">
                  <span className="partition-name">
                    <span className="legend-swatch" style={{ backgroundColor: color }} />
                    {p.name}
                  </span>
                  <span className="mono tabular" style={{ fontSize: 12, fontWeight: 500 }}>
                    {p.usedPct.toFixed(1)}% / {p.budgetPct}%
                  </span>
                </div>

                <div className="partition-bar-track" aria-hidden="true">
                  <div
                    className="partition-bar-fill"
                    style={{ width: `${fillPct}%`, backgroundColor: color }}
                  />
                  <div
                    className="partition-budget-mark"
                    style={{ left: `${p.budgetPct}%` }}
                    title={`Configured APS budget: ${p.budgetPct}%`}
                  />
                </div>

                <div className="partition-meta mono tabular">
                  <span>
                    {(p.usedUs / 1000).toFixed(1)} ms / {(p.budgetUs / 1000).toFixed(1)} ms
                  </span>
                  {p.id === 0 ? (
                    <span style={{ color: p.bankrupt ? '#B91C1C' : '#475569' }}>
                      Crit {(p.criticalUsedUs / 1000).toFixed(1)}/{(p.criticalBudgetUs / 1000).toFixed(0)} ms
                    </span>
                  ) : p.throttledUs > 0 ? (
                    <span style={{ color: '#B45309' }}>
                      Clamped {(p.throttledUs / 1000).toFixed(1)} ms
                    </span>
                  ) : (
                    <span>No throttling</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
