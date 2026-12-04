import type { ScenarioId, SimulationConfig } from './types';

export interface ScenarioPreset {
  id: ScenarioId;
  label: string;
  shortLabel: string;
  summary: string;
  hardwareProfile: string;
  config: SimulationConfig;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'nominal-encoder-10khz',
    label: 'Nominal 10 kHz motor-encoder IRQ',
    shortLabel: 'Nominal 10 kHz',
    summary:
      'Steady 10 kHz quadrature encoder interrupts on ARMv8 GIC with balanced APS budgets (40% / 35% / 25%) and zero contention.',
    hardwareProfile: 'ARMv8 Cortex-A76 · 1.92 GHz Generic Timer · IRQ 33',
    config: {
      scenarioId: 'nominal-encoder-10khz',
      seed: 0x8010c0de,
      irqRateKhz: 10,
      sampleCount: 640,
      windowMs: 100,
      deadlineNs: 15000,
      cyclesPerSec: 1_920_000_000,
      deliveryMode: 'SIGEV_PULSE',
      safetyBudgetPct: 40,
      sensorBudgetPct: 35,
      criticalBudgetMs: 6,
      bankruptcyPolicy: 'CANCEL_BUDGET',
      telemetryFlood: false,
      nestedDmaBurst: false,
      cacheColdJitter: false
    }
  },
  {
    id: 'telemetry-runaway-flood',
    label: 'Telemetry runaway flood (APS vs FIFO)',
    shortLabel: 'Runaway flood',
    summary:
      'A misconfigured Telemetry-Log thread floods CPU cycles. APS clamps Telemetry-Log at 25% and preserves Safety-IST latency while SCHED_FIFO starves.',
    hardwareProfile: 'ARMv8 Cortex-A76 · 1.92 GHz · APS Isolation Audit',
    config: {
      scenarioId: 'telemetry-runaway-flood',
      seed: 0x8020f10d,
      irqRateKhz: 12,
      sampleCount: 640,
      windowMs: 100,
      deadlineNs: 15000,
      cyclesPerSec: 1_920_000_000,
      deliveryMode: 'SIGEV_PULSE',
      safetyBudgetPct: 40,
      sensorBudgetPct: 35,
      criticalBudgetMs: 6,
      bankruptcyPolicy: 'CANCEL_BUDGET',
      telemetryFlood: true,
      nestedDmaBurst: false,
      cacheColdJitter: false
    }
  },
  {
    id: 'nested-dma-bankruptcy',
    label: 'Nested prio-255 DMA burst & bankruptcy',
    shortLabel: 'DMA bankruptcy',
    summary:
      'High-frequency 24 kHz IRQ surge plus nested priority-255 DMA interrupts exhaust Safety-IST normal and critical budgets, exercising SCHED_APS_BNKR_* policies.',
    hardwareProfile: 'x86_64 Embedded · 2.40 GHz TSC · Prio-255 DMA',
    config: {
      scenarioId: 'nested-dma-bankruptcy',
      seed: 0x8030b47c,
      irqRateKhz: 24,
      sampleCount: 640,
      windowMs: 100,
      deadlineNs: 15000,
      cyclesPerSec: 2_400_000_000,
      deliveryMode: 'SIGEV_INTR',
      safetyBudgetPct: 30,
      sensorBudgetPct: 40,
      criticalBudgetMs: 3,
      bankruptcyPolicy: 'CANCEL_BUDGET',
      telemetryFlood: true,
      nestedDmaBurst: true,
      cacheColdJitter: false
    }
  },
  {
    id: 'cache-cold-isr-audit',
    label: 'Cache-cold ISR-to-IST jitter audit',
    shortLabel: 'Cache-cold audit',
    summary:
      'Evaluates L1/L2 instruction and TLB cache eviction bursts between InterruptAttachEvent() and InterruptWait_r() / MsgReceivePulse() IST wake.',
    hardwareProfile: 'ARMv8 Cortex-A76 · 1.92 GHz · Cache-Cold Probe',
    config: {
      scenarioId: 'cache-cold-isr-audit',
      seed: 0x8040cac7,
      irqRateKhz: 14,
      sampleCount: 640,
      windowMs: 100,
      deadlineNs: 15000,
      cyclesPerSec: 1_920_000_000,
      deliveryMode: 'SIGEV_INTR',
      safetyBudgetPct: 45,
      sensorBudgetPct: 30,
      criticalBudgetMs: 6,
      bankruptcyPolicy: 'BASIC',
      telemetryFlood: false,
      nestedDmaBurst: false,
      cacheColdJitter: true
    }
  }
];

export function getScenarioPreset(id: ScenarioId): ScenarioPreset {
  const found = SCENARIO_PRESETS.find((s) => s.id === id);
  return found ?? SCENARIO_PRESETS[0];
}
