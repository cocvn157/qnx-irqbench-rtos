import { CheckCircle2 } from 'lucide-react';
import type { ComparisonResult, KevDecodedStream } from '../engine/types';

interface SchedulerCompareTableProps {
  result: ComparisonResult;
  kevSummary: KevDecodedStream;
}

function fmtNs(v: number): string {
  return `${v.toLocaleString('en-US')} ns`;
}

export function SchedulerCompareTable({
  result,
  kevSummary
}: SchedulerCompareTableProps) {
  const { aps, fifo } = result;
  const rows = [
    { label: 'APS (SCHED_APS)', run: aps, highlight: true },
    { label: 'Standard FIFO (SCHED_FIFO)', run: fifo, highlight: false }
  ];

  return (
    <section className="panel" aria-label="APS versus standard FIFO scheduler comparison">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">APS vs Standard FIFO percentile audit</h2>
          <p className="panel-subtitle">
            Exact sorted nanosecond percentiles across {result.config.sampleCount} hardware IRQ samples
          </p>
        </div>
        <span className="mono tabular" style={{ fontSize: 12, color: '#475569' }}>
          {result.p99ImprovementRatio > 1.15
            ? `APS cuts p99 by ${result.p99ImprovementRatio.toFixed(1)}x (${result.starvationAvoidedDeadlines} misses avoided)`
            : 'Nominal contention parity'}
        </span>
      </div>

      <div className="panel-body">
        <div className="table-scroll">
          <table className="audit-table">
            <thead>
              <tr>
                <th>Scheduler</th>
                <th className="num">Min</th>
                <th className="num">p50</th>
                <th className="num">p95</th>
                <th className="num">p99</th>
                <th className="num">p99.9</th>
                <th className="num">Max</th>
                <th className="num">Missed</th>
                <th className="num">Compliance</th>
              </tr>
            </thead>
            <tbody className="mono tabular">
              {rows.map(({ label, run, highlight }) => (
                <tr key={label}>
                  <td
                    style={{
                      fontFamily: 'IBM Plex Sans, sans-serif',
                      fontWeight: highlight ? 600 : 500,
                      color: highlight ? '#115E59' : '#0F172A'
                    }}
                  >
                    {label}
                  </td>
                  <td className="num">{fmtNs(run.stats.minNs)}</td>
                  <td className="num">{fmtNs(run.stats.p50Ns)}</td>
                  <td className="num">{fmtNs(run.stats.p95Ns)}</td>
                  <td
                    className="num"
                    style={{
                      fontWeight: 600,
                      color:
                        run.stats.p99Ns > result.config.deadlineNs ? '#B91C1C' : '#115E59'
                    }}
                  >
                    {fmtNs(run.stats.p99Ns)}
                  </td>
                  <td className="num">{fmtNs(run.stats.p999Ns)}</td>
                  <td className="num">{fmtNs(run.stats.maxNs)}</td>
                  <td
                    className="num"
                    style={{
                      color: run.stats.missedDeadlines > 0 ? '#B91C1C' : '#115E59',
                      fontWeight: 500
                    }}
                  >
                    {run.stats.missedDeadlines}
                  </td>
                  <td className="num">{run.stats.deadlineCompliancePct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="kev-footer mono tabular">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#115E59' }}>
            <CheckCircle2 size={15} strokeWidth={1.5} />
            <span>
              Binary .kev stream verified (magic QKEV v{kevSummary.header.version})
            </span>
          </span>
          <span>
            {kevSummary.records.length} kernel events · {kevSummary.byteLength.toLocaleString('en-US')}{' '}
            bytes · CRC-32 0x{kevSummary.crc32.toString(16).padStart(8, '0').toUpperCase()}
          </span>
        </div>
      </div>
    </section>
  );
}
