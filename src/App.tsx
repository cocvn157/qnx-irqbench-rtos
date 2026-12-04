import { useEffect, useMemo, useState } from 'react';
import { ApsWindowGantt } from './components/ApsWindowGantt';
import { CodelabView } from './components/CodelabView';
import { ControlBenchPanel } from './components/ControlBenchPanel';
import { HeaderBar, type AppTab } from './components/HeaderBar';
import { LatencyHistogramChart } from './components/LatencyHistogramChart';
import { SchedulerCompareTable } from './components/SchedulerCompareTable';
import { TargetSourceView } from './components/TargetSourceView';
import { CODELAB_MODULES } from './engine/codelabData';
import { runIrqApsComparison } from './engine/irqApsEngine';
import { buildKevRecordsFromResult, decodeKevStream, encodeKevStream } from './engine/kevCodec';
import { getScenarioPreset } from './engine/scenarios';
import type { ScenarioId, SimulationConfig } from './engine/types';

function readTabFromHash(): AppTab {
  if (typeof window === 'undefined') return 'workbench';
  const raw = window.location.hash.replace(/^#/, '').toLowerCase();
  if (raw === 'codelab') return 'codelab';
  if (raw === 'target') return 'target';
  return 'workbench';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => readTabFromHash());
  const [config, setConfig] = useState<SimulationConfig>(
    () => ({ ...getScenarioPreset('telemetry-runaway-flood').config })
  );
  const [completedCodelabIds, setCompletedCodelabIds] = useState<string[]>([]);

  useEffect(() => {
    const onHashChange = () => setActiveTab(readTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '1') selectTab('workbench');
      else if (e.key === '2') selectTab('codelab');
      else if (e.key === '3') selectTab('target');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectTab = (tab: AppTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const nextHash = `#${tab}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    }
  };

  const result = useMemo(() => runIrqApsComparison(config), [config]);

  const { kevBytes, kevSummary } = useMemo(() => {
    const { header, records } = buildKevRecordsFromResult(result);
    const bytes = encodeKevStream(header, records);
    const decoded = decodeKevStream(bytes);
    return { kevBytes: bytes, kevSummary: decoded };
  }, [result]);

  const handleSelectScenario = (id: ScenarioId) => {
    const preset = getScenarioPreset(id);
    setConfig({ ...preset.config });
  };

  const handleChangeConfig = (patch: Partial<SimulationConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleResetScenario = () => {
    const preset = getScenarioPreset(config.scenarioId);
    setConfig({ ...preset.config });
  };

  const handleExportKev = () => {
    const arrayBuffer = kevBytes.buffer.slice(
      kevBytes.byteOffset,
      kevBytes.byteOffset + kevBytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([arrayBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qnx_irqbench_${config.scenarioId}.kev`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCompleteModule = (moduleId: string) => {
    setCompletedCodelabIds((prev) => (prev.includes(moduleId) ? prev : [...prev, moduleId]));
  };

  const handleLoadPresetInWorkbench = (scenarioId: ScenarioId) => {
    handleSelectScenario(scenarioId);
    selectTab('workbench');
  };

  const apsStats = result.aps.stats;
  const fifoStats = result.fifo.stats;
  const apsWithinDeadline = apsStats.p99Ns <= config.deadlineNs;

  return (
    <div className="app-shell">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={selectTab}
        triggerState={result.aps.triggerState}
        onExportKev={handleExportKev}
        completedCodelabCount={completedCodelabIds.length}
        totalCodelabCount={CODELAB_MODULES.length}
      />

      <main className="main-content">
        {activeTab === 'workbench' && (
          <div className="workbench-layout">
            <ControlBenchPanel
              config={config}
              onSelectScenario={handleSelectScenario}
              onChangeConfig={handleChangeConfig}
              onResetScenario={handleResetScenario}
            />

            <div className="telemetry-stage">
              {/* Top 4 compact pure-number KPI stat cards */}
              <div className="stat-grid" aria-label="Headline interrupt and APS telemetry">
                <div className="stat-card">
                  <span className="stat-label">APS p99 latency</span>
                  <span
                    className={`stat-value mono tabular ${apsWithinDeadline ? 'accent' : 'danger'}`}
                  >
                    {apsStats.p99Ns.toLocaleString('en-US')} ns
                  </span>
                  <span className={`stat-delta mono tabular ${apsWithinDeadline ? 'good' : 'bad'}`}>
                    {apsWithinDeadline
                      ? `${(config.deadlineNs - apsStats.p99Ns).toLocaleString('en-US')} ns under deadline`
                      : `${(apsStats.p99Ns - config.deadlineNs).toLocaleString('en-US')} ns over deadline`}
                  </span>
                </div>

                <div className="stat-card">
                  <span className="stat-label">Standard FIFO p99</span>
                  <span
                    className={`stat-value mono tabular ${
                      fifoStats.p99Ns > config.deadlineNs ? 'danger' : ''
                    }`}
                  >
                    {fifoStats.p99Ns.toLocaleString('en-US')} ns
                  </span>
                  <span className="stat-delta mono tabular">
                    {result.p99ImprovementRatio > 1.15
                      ? `${result.p99ImprovementRatio.toFixed(1)}x slower than APS`
                      : 'Matches APS at nominal load'}
                  </span>
                </div>

                <div className="stat-card">
                  <span className="stat-label">Deadline misses</span>
                  <span
                    className={`stat-value mono tabular ${
                      apsStats.missedDeadlines === 0 ? 'accent' : 'danger'
                    }`}
                  >
                    {apsStats.missedDeadlines} / {fifoStats.missedDeadlines}
                  </span>
                  <span
                    className={`stat-delta mono tabular ${
                      result.starvationAvoidedDeadlines > 0 ? 'good' : ''
                    }`}
                  >
                    {result.starvationAvoidedDeadlines > 0
                      ? `${result.starvationAvoidedDeadlines} saved vs FIFO`
                      : 'APS vs FIFO count'}
                  </span>
                </div>

                <div className="stat-card">
                  <span className="stat-label">APS window conserved</span>
                  <span className="stat-value mono tabular">
                    {(result.aps.conservedWindowUs / 1000).toFixed(1)} ms
                  </span>
                  <span
                    className={`stat-delta mono tabular ${
                      result.aps.bankruptcyCount > 0
                        ? 'bad'
                        : result.aps.criticalBorrowedTotalUs > 0
                          ? 'warn'
                          : 'good'
                    }`}
                  >
                    {result.aps.bankruptcyCount > 0
                      ? `${result.aps.bankruptcyCount} bankruptcy event`
                      : `Crit borrow ${(result.aps.criticalBorrowedTotalUs / 1000).toFixed(1)} ms`}
                  </span>
                </div>
              </div>

              <LatencyHistogramChart result={result} />
              <ApsWindowGantt result={result} />
              <SchedulerCompareTable result={result} kevSummary={kevSummary} />
            </div>
          </div>
        )}

        {activeTab === 'codelab' && (
          <CodelabView
            completedIds={completedCodelabIds}
            onCompleteModule={handleCompleteModule}
            onLoadPresetInWorkbench={handleLoadPresetInWorkbench}
          />
        )}

        {activeTab === 'target' && <TargetSourceView />}
      </main>
    </div>
  );
}
