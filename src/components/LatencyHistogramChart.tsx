import { useState } from 'react';
import type { ComparisonResult, HistogramBin } from '../engine/types';

interface LatencyHistogramChartProps {
  result: ComparisonResult;
}

type SeriesMode = 'both' | 'aps' | 'fifo';

function formatNs(ns: number): string {
  return `${ns.toLocaleString('en-US')} ns`;
}

export function LatencyHistogramChart({ result }: LatencyHistogramChartProps) {
  const [seriesMode, setSeriesMode] = useState<SeriesMode>('both');
  const [hoveredBin, setHoveredBin] = useState<HistogramBin | null>(null);

  const { histogram, histogramMaxNs, aps, fifo, config } = result;
  const width = 840;
  const height = 290;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 34;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let maxCount = 10;
  for (const b of histogram) {
    if (seriesMode !== 'fifo' && b.apsCount > maxCount) maxCount = b.apsCount;
    if (seriesMode !== 'aps' && b.fifoCount > maxCount) maxCount = b.fifoCount;
  }
  const yCeiling = Math.ceil(maxCount / 20) * 20;

  const xScale = (ns: number) =>
    padLeft + Math.min(1, Math.max(0, ns / histogramMaxNs)) * plotW;
  const yScale = (count: number) => padTop + plotH - (count / yCeiling) * plotH;

  const barStep = plotW / histogram.length;
  const deadlineX = xScale(config.deadlineNs);
  const apsP99X = xScale(aps.stats.p99Ns);
  const fifoP99X = xScale(fifo.stats.p99Ns);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(t * yCeiling));
  const xTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => Math.round(t * histogramMaxNs));

  return (
    <section className="panel" aria-label="IRQ-to-IST latency histogram">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">IRQ-to-IST latency histogram (ns)</h2>
          <p className="panel-subtitle">
            {config.deliveryMode} wake path quantized at{' '}
            {(config.cyclesPerSec / 1e9).toFixed(2)} GHz ClockCycles vs{' '}
            {formatNs(config.deadlineNs)} deadline
          </p>
        </div>

        <div className="chart-toolbar">
          <div className="legend-inline">
            <span className="legend-item">
              <span className="legend-swatch" style={{ backgroundColor: '#0F766E' }} />
              <span>APS (SCHED_APS)</span>
            </span>
            <span className="legend-item">
              <span
                className="legend-swatch"
                style={{ backgroundColor: 'rgba(220, 38, 38, 0.34)', border: '1px solid #DC2626' }}
              />
              <span>Standard FIFO</span>
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ backgroundColor: '#0F172A' }} />
              <span>Deadline ({(config.deadlineNs / 1000).toFixed(0)} us)</span>
            </span>
          </div>

          <div className="segmented" role="group" aria-label="Histogram series selector">
            <button
              type="button"
              className={`seg-btn ${seriesMode === 'both' ? 'active' : ''}`}
              onClick={() => setSeriesMode('both')}
            >
              APS + FIFO
            </button>
            <button
              type="button"
              className={`seg-btn ${seriesMode === 'aps' ? 'active' : ''}`}
              onClick={() => setSeriesMode('aps')}
            >
              APS
            </button>
            <button
              type="button"
              className={`seg-btn ${seriesMode === 'fifo' ? 'active' : ''}`}
              onClick={() => setSeriesMode('fifo')}
            >
              FIFO
            </button>
          </div>
        </div>
      </div>

      <div className="panel-body">
        <div className="svg-chart-wrap">
          <svg
            className="svg-chart"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Latency histogram comparing APS p99 ${aps.stats.p99Ns} ns and FIFO p99 ${fifo.stats.p99Ns} ns`}
          >
            {/* Oscilloscope graticule */}
            <rect
              x={padLeft}
              y={padTop}
              width={plotW}
              height={plotH}
              fill="#F8FAFC"
              stroke="rgba(15, 23, 42, 0.08)"
            />

            {yTicks.map((tick) => {
              const y = yScale(tick);
              return (
                <g key={`y-${tick}`}>
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={y}
                    y2={y}
                    stroke="rgba(15, 23, 42, 0.07)"
                    strokeDasharray={tick === 0 ? undefined : '2 3'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#64748B"
                    className="mono tabular"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {xTicks.map((tick) => {
              const x = xScale(tick);
              return (
                <g key={`x-${tick}`}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={padTop + plotH}
                    stroke="rgba(15, 23, 42, 0.06)"
                  />
                  <text
                    x={x}
                    y={padTop + plotH + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#64748B"
                    className="mono tabular"
                  >
                    {tick === 0 ? '0' : `${Math.round(tick / 1000)}k`}
                  </text>
                </g>
              );
            })}

            <text
              x={padLeft + plotW / 2}
              y={height - 6}
              textAnchor="middle"
              fontSize="11"
              fill="#475569"
            >
              IRQ-to-IST wake latency (ns)
            </text>

            {/* FIFO series bars */}
            {seriesMode !== 'aps' &&
              histogram.map((bin) => {
                if (bin.fifoCount === 0) return null;
                const bx = padLeft + bin.binIndex * barStep + 1.5;
                const bw = Math.max(2, barStep - 3);
                const by = yScale(bin.fifoCount);
                const bh = padTop + plotH - by;
                return (
                  <rect
                    key={`fifo-${bin.binIndex}`}
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    rx="1.5"
                    fill="rgba(220, 38, 38, 0.24)"
                    stroke="#DC2626"
                    strokeWidth="1"
                  />
                );
              })}

            {/* APS series bars */}
            {seriesMode !== 'fifo' &&
              histogram.map((bin) => {
                if (bin.apsCount === 0) return null;
                const bx = padLeft + bin.binIndex * barStep + (seriesMode === 'both' ? 3.5 : 1.5);
                const bw = Math.max(2, barStep - (seriesMode === 'both' ? 7 : 3));
                const by = yScale(bin.apsCount);
                const bh = padTop + plotH - by;
                return (
                  <rect
                    key={`aps-${bin.binIndex}`}
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    rx="1.5"
                    fill="#0F766E"
                    fillOpacity="0.88"
                  />
                );
              })}

            {/* Hard RT deadline marker */}
            <line
              x1={deadlineX}
              x2={deadlineX}
              y1={padTop - 4}
              y2={padTop + plotH}
              stroke="#0F172A"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text
              x={Math.min(padLeft + plotW - 84, Math.max(padLeft + 4, deadlineX + 5))}
              y={padTop - 10}
              fontSize="11"
              fontWeight="500"
              fill="#0F172A"
              className="mono tabular"
            >
              Deadline {(config.deadlineNs / 1000).toFixed(0)} us
            </text>

            {/* APS p99 cursor */}
            {seriesMode !== 'fifo' && (
              <g>
                <line
                  x1={apsP99X}
                  x2={apsP99X}
                  y1={padTop}
                  y2={padTop + plotH}
                  stroke="#0F766E"
                  strokeWidth="1.5"
                />
                <circle cx={apsP99X} cy={padTop + 14} r="3.5" fill="#0F766E" />
                <text
                  x={
                    Math.abs(deadlineX - apsP99X) < 120 && deadlineX > apsP99X
                      ? deadlineX + 8
                      : apsP99X > padLeft + plotW - 150
                        ? apsP99X - 8
                        : apsP99X + 8
                  }
                  y={padTop + 18}
                  textAnchor={
                    Math.abs(deadlineX - apsP99X) < 120 && deadlineX > apsP99X
                      ? 'start'
                      : apsP99X > padLeft + plotW - 150
                        ? 'end'
                        : 'start'
                  }
                  fontSize="11"
                  fontWeight="500"
                  fill="#115E59"
                  stroke="#F8FAFC"
                  strokeWidth="4"
                  paintOrder="stroke"
                  className="mono tabular"
                >
                  APS p99 {aps.stats.p99Ns.toLocaleString('en-US')} ns
                </text>
              </g>
            )}

            {/* FIFO p99 cursor */}
            {seriesMode !== 'aps' && Math.abs(fifoP99X - apsP99X) > 42 && (
              <g>
                <line
                  x1={fifoP99X}
                  x2={fifoP99X}
                  y1={padTop}
                  y2={padTop + plotH}
                  stroke="#DC2626"
                  strokeWidth="1.5"
                />
                <circle cx={fifoP99X} cy={padTop + 32} r="3.5" fill="#DC2626" />
                <text
                  x={fifoP99X > padLeft + plotW - 150 ? fifoP99X - 8 : fifoP99X + 8}
                  y={padTop + 36}
                  textAnchor={fifoP99X > padLeft + plotW - 150 ? 'end' : 'start'}
                  fontSize="11"
                  fontWeight="500"
                  fill="#B91C1C"
                  stroke="#F8FAFC"
                  strokeWidth="4"
                  paintOrder="stroke"
                  className="mono tabular"
                >
                  FIFO p99 {fifo.stats.p99Ns.toLocaleString('en-US')} ns
                </text>
              </g>
            )}

            {/* Interactive hover hit zones */}
            {histogram.map((bin) => (
              <rect
                key={`hit-${bin.binIndex}`}
                x={padLeft + bin.binIndex * barStep}
                y={padTop}
                width={barStep}
                height={plotH}
                fill={
                  hoveredBin?.binIndex === bin.binIndex
                    ? 'rgba(15, 23, 42, 0.05)'
                    : 'transparent'
                }
                onMouseEnter={() => setHoveredBin(bin)}
                onMouseLeave={() => setHoveredBin(null)}
              />
            ))}
          </svg>
        </div>

        <div className="probe-strip mono tabular">
          {hoveredBin ? (
            <>
              <span>
                Probe bin [{hoveredBin.minNs.toLocaleString('en-US')} ..{' '}
                {hoveredBin.maxNs.toLocaleString('en-US')} ns]
              </span>
              <span>
                APS samples: <strong>{hoveredBin.apsCount}</strong> · FIFO samples:{' '}
                <strong>{hoveredBin.fifoCount}</strong>
              </span>
            </>
          ) : (
            <>
              <span>
                APS p50 {formatNs(aps.stats.p50Ns)} · p95 {formatNs(aps.stats.p95Ns)} · p99.9{' '}
                {formatNs(aps.stats.p999Ns)} · max {formatNs(aps.stats.maxNs)}
              </span>
              <span>
                Hover bars to probe bins ({config.sampleCount} samples)
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
