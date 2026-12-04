import { RotateCcw } from 'lucide-react';
import { normalizePartitionBudgets } from '../engine/irqApsEngine';
import { SCENARIO_PRESETS } from '../engine/scenarios';
import type {
  BankruptcyPolicy,
  DeliveryMode,
  ScenarioId,
  SimulationConfig
} from '../engine/types';

interface ControlBenchPanelProps {
  config: SimulationConfig;
  onSelectScenario: (id: ScenarioId) => void;
  onChangeConfig: (patch: Partial<SimulationConfig>) => void;
  onResetScenario: () => void;
}

export function ControlBenchPanel({
  config,
  onSelectScenario,
  onChangeConfig,
  onResetScenario
}: ControlBenchPanelProps) {
  const { safetyPct, sensorPct, telemetryPct } = normalizePartitionBudgets(
    config.safetyBudgetPct,
    config.sensorBudgetPct
  );

  return (
    <aside className="panel" aria-label="Bench scenario and scheduler controls">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Instrument controls</h2>
          <p className="panel-subtitle">Deterministic QNX 8.0 bench</p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={onResetScenario}
          title="Reset current scenario defaults"
        >
          <RotateCcw size={15} strokeWidth={1.5} />
          <span>Reset</span>
        </button>
      </div>

      <div className="panel-body control-bench">
        {/* Preset Stress Scenarios */}
        <div className="control-section">
          <h3 className="section-label">Stress scenarios</h3>
          <div className="scenario-list">
            {SCENARIO_PRESETS.map((preset) => {
              const active = config.scenarioId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`scenario-btn ${active ? 'active' : ''}`}
                  onClick={() => onSelectScenario(preset.id)}
                  aria-pressed={active}
                >
                  <span className="scenario-btn-title">{preset.shortLabel}</span>
                  <span className="scenario-btn-meta">{preset.hardwareProfile}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* IRQ & Delivery Parameters */}
        <div className="control-section">
          <h3 className="section-label">Interrupt &amp; APS budgets</h3>

          <div className="field-group">
            <div className="field-row">
              <label className="field-label" htmlFor="irq-rate-slider">
                IRQ rate
              </label>
              <span className="field-value mono tabular">{config.irqRateKhz} kHz</span>
            </div>
            <input
              id="irq-rate-slider"
              type="range"
              min={4}
              max={32}
              step={2}
              value={config.irqRateKhz}
              onChange={(e) => onChangeConfig({ irqRateKhz: Number(e.target.value) })}
            />
          </div>

          <div className="field-group">
            <div className="field-row">
              <label className="field-label" htmlFor="safety-budget-slider">
                Safety-IST APS budget
              </label>
              <span className="field-value mono tabular">
                {safetyPct}% · Tel {telemetryPct}%
              </span>
            </div>
            <input
              id="safety-budget-slider"
              type="range"
              min={20}
              max={55}
              step={5}
              value={safetyPct}
              onChange={(e) => onChangeConfig({ safetyBudgetPct: Number(e.target.value) })}
            />
            <div className="field-row" style={{ fontSize: 11, color: '#64748B' }}>
              <span className="mono tabular">Safety {safetyPct}%</span>
              <span className="mono tabular">Sensor {sensorPct}%</span>
              <span className="mono tabular">Tel {telemetryPct}%</span>
            </div>
          </div>

          <div className="field-group">
            <div className="field-row">
              <label className="field-label" htmlFor="critical-budget-slider">
                Critical time (critical_ms)
              </label>
              <span className="field-value mono tabular">{config.criticalBudgetMs} ms</span>
            </div>
            <input
              id="critical-budget-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={config.criticalBudgetMs}
              onChange={(e) => onChangeConfig({ criticalBudgetMs: Number(e.target.value) })}
            />
          </div>

          <div className="field-group">
            <span className="field-label">IST event delivery</span>
            <div className="segmented" role="group" aria-label="IST event delivery mode">
              {(['SIGEV_INTR', 'SIGEV_PULSE'] as DeliveryMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn mono ${config.deliveryMode === mode ? 'active' : ''}`}
                  onClick={() => onChangeConfig({ deliveryMode: mode })}
                >
                  {mode === 'SIGEV_INTR' ? 'SIGEV_INTR' : 'SIGEV_PULSE'}
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">APS bankruptcy policy</span>
            <div className="segmented" role="group" aria-label="APS bankruptcy policy">
              {(
                [
                  { id: 'BASIC', label: 'Basic' },
                  { id: 'CANCEL_BUDGET', label: 'Cancel' },
                  { id: 'REBOOT', label: 'Reboot' }
                ] as { id: BankruptcyPolicy; label: string }[]
              ).map((pol) => (
                <button
                  key={pol.id}
                  type="button"
                  className={`seg-btn ${config.bankruptcyPolicy === pol.id ? 'active' : ''}`}
                  onClick={() => onChangeConfig({ bankruptcyPolicy: pol.id })}
                >
                  {pol.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Fault & Contention Injection */}
        <div className="control-section">
          <h3 className="section-label">Contention injection</h3>
          <div className="toggle-list">
            <button
              type="button"
              className="toggle-row"
              onClick={() => onChangeConfig({ telemetryFlood: !config.telemetryFlood })}
              aria-pressed={config.telemetryFlood}
            >
              <span className="toggle-row-text">
                <span className="toggle-title">Telemetry runaway flood</span>
                <span className="toggle-desc">High-prio CPU saturation</span>
              </span>
              <span className={`switch ${config.telemetryFlood ? 'on danger-switch' : ''}`}>
                <span className="switch-knob" />
              </span>
            </button>

            <button
              type="button"
              className="toggle-row"
              onClick={() => onChangeConfig({ nestedDmaBurst: !config.nestedDmaBurst })}
              aria-pressed={config.nestedDmaBurst}
            >
              <span className="toggle-row-text">
                <span className="toggle-title">Nested prio-255 DMA burst</span>
                <span className="toggle-desc">Drives critical-time overrun</span>
              </span>
              <span className={`switch ${config.nestedDmaBurst ? 'on' : ''}`}>
                <span className="switch-knob" />
              </span>
            </button>

            <button
              type="button"
              className="toggle-row"
              onClick={() => onChangeConfig({ cacheColdJitter: !config.cacheColdJitter })}
              aria-pressed={config.cacheColdJitter}
            >
              <span className="toggle-row-text">
                <span className="toggle-title">Cache-cold ISR/TLB spikes</span>
                <span className="toggle-desc">L1/L2 eviction tail jitter</span>
              </span>
              <span className={`switch ${config.cacheColdJitter ? 'on' : ''}`}>
                <span className="switch-knob" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
