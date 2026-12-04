export type DeliveryMode = 'SIGEV_INTR' | 'SIGEV_PULSE';

export type BankruptcyPolicy = 'BASIC' | 'CANCEL_BUDGET' | 'REBOOT';

export type ScenarioId =
  | 'nominal-encoder-10khz'
  | 'telemetry-runaway-flood'
  | 'nested-dma-bankruptcy'
  | 'cache-cold-isr-audit';

export type PartitionId = 0 | 1 | 2;

export interface PartitionSpec {
  id: PartitionId;
  name: string;
  role: string;
  budgetPct: number;
  criticalMs: number;
}

export interface SimulationConfig {
  scenarioId: ScenarioId;
  seed: number;
  irqRateKhz: number;           // 2 to 40 kHz
  sampleCount: number;          // Deterministic IRQ samples captured
  windowMs: number;             // APS sliding window (default 100 ms)
  deadlineNs: number;           // Real-time IST dispatch deadline (ns)
  cyclesPerSec: number;         // SYSPAGE_ENTRY(qtime)->cycles_per_sec (Hz)
  deliveryMode: DeliveryMode;   // SIGEV_INTR vs SIGEV_PULSE
  safetyBudgetPct: number;      // Partition 0 ("Safety-IST") CPU budget %
  sensorBudgetPct: number;      // Partition 1 ("Sensor-Fusion") CPU budget %
  criticalBudgetMs: number;     // Safety-IST critical-time budget (ms per window)
  bankruptcyPolicy: BankruptcyPolicy;
  telemetryFlood: boolean;      // Simulates runaway high-prio Telemetry-Log thread
  nestedDmaBurst: boolean;      // Simulates priority-255 nested DMA preemption + critical overrun
  cacheColdJitter: boolean;     // Simulates L1/L2 cold-cache TLB miss spikes in ISR->IST path
}

export interface IrqSample {
  index: number;
  timestampNs: number;
  deltaCycles: number;
  latencyNs: number;
  missedDeadline: boolean;
  borrowedCritical: boolean;
  bankruptcyTriggered: boolean;
}

export interface PercentileStats {
  minNs: number;
  p50Ns: number;
  p95Ns: number;
  p99Ns: number;
  p999Ns: number;
  maxNs: number;
  meanNs: number;
  jitterSpanNs: number;
  totalSamples: number;
  missedDeadlines: number;
  deadlineCompliancePct: number;
}

export type WindowSlotOwner = 'safety' | 'sensor' | 'telemetry' | 'idle' | 'halt';

export interface ApsWindowSlot {
  slotIndex: number;
  startUs: number;
  durationUs: number;
  owner: WindowSlotOwner;
  safetyUs: number;
  sensorUs: number;
  telemetryUs: number;
  idleUs: number;
  haltUs: number;
  criticalBorrowedUs: number;
  bankruptcyEvent: boolean;
  throttledTelemetryUs: number;
}

export interface PartitionTelemetry {
  id: PartitionId;
  name: string;
  budgetPct: number;
  budgetUs: number;
  usedUs: number;
  usedPct: number;
  criticalBudgetUs: number;
  criticalUsedUs: number;
  throttledUs: number;
  bankrupt: boolean;
}

export interface HistogramBin {
  binIndex: number;
  minNs: number;
  maxNs: number;
  apsCount: number;
  fifoCount: number;
}

export type TriggerState = 'NOMINAL' | 'CRITICAL_BORROW' | 'BANKRUPTCY';

export interface SchedulerRunResult {
  scheduler: 'APS' | 'FIFO';
  samples: IrqSample[];
  stats: PercentileStats;
  partitions: PartitionTelemetry[];
  windowSlots: ApsWindowSlot[];
  totalWindowUs: number;
  conservedWindowUs: number;
  bankruptcyCount: number;
  criticalBorrowedTotalUs: number;
  watchdogHaltedAtUs: number | null;
  triggerState: TriggerState;
}

export interface ComparisonResult {
  config: SimulationConfig;
  aps: SchedulerRunResult;
  fifo: SchedulerRunResult;
  histogram: HistogramBin[];
  histogramMaxNs: number;
  p99ReductionNs: number;
  p99ImprovementRatio: number;
  starvationAvoidedDeadlines: number;
}

export type KevEventClass = 0x01 | 0x02 | 0x03 | 0x04;

export type KevEventId =
  | 0x0010 // INT_ENTER
  | 0x0011 // INT_EXIT
  | 0x0020 // IST_WAKE
  | 0x0021 // IST_COMPLETE
  | 0x0030 // APS_SLICE
  | 0x0031 // APS_CRIT_BORROW
  | 0x0032; // APS_BANKRUPTCY

export interface KevHeader {
  magic: number;
  version: number;
  windowMs: number;
  cyclesPerSec: number;
  recordCount: number;
  irqVector: number;
  flags: number;
}

export interface KevRecord {
  timestampNs: number;
  eventClass: KevEventClass;
  eventId: KevEventId;
  partitionId: number;
  threadId: number;
  data0: number;
  data1: number;
}

export interface KevDecodedStream {
  header: KevHeader;
  records: KevRecord[];
  crc32: number;
  crcValid: boolean;
  byteLength: number;
}

export interface CodelabQuiz {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CodelabModule {
  id: string;
  index: number;
  title: string;
  durationMin: number;
  qnxApiFocus: string[];
  summary: string;
  objective: string;
  technicalDeepDive: string[];
  codeSnippetTitle: string;
  codeSnippet: string;
  shellCommandTitle: string;
  shellCommand: string;
  workbenchPresetId: ScenarioId;
  workbenchCue: string;
  quiz: CodelabQuiz;
}
