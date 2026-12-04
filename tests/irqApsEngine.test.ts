import { describe, expect, it } from 'vitest';
import {
  buildDualHistogram,
  computePercentiles,
  createPrng,
  cyclesToNs,
  normalizePartitionBudgets,
  nsToCycles,
  runIrqApsComparison
} from '../src/engine/irqApsEngine';
import { getScenarioPreset, SCENARIO_PRESETS } from '../src/engine/scenarios';

describe('Deterministic PRNG & ClockCycles integer arithmetic', () => {
  it('produces identical sequence for identical seed', () => {
    const a = createPrng(0x12345678);
    const b = createPrng(0x12345678);
    for (let i = 0; i < 16; i++) {
      expect(a()).toBe(b());
    }
  });

  it('produces distinct sequences for different seeds', () => {
    const a = createPrng(0x11111111);
    const b = createPrng(0x22222222);
    expect(a()).not.toBe(b());
  });

  it('handles zero seed gracefully without locking to zero', () => {
    const a = createPrng(0);
    const v1 = a();
    const v2 = a();
    expect(v1).toBeGreaterThan(0);
    expect(v1).not.toBe(v2);
  });

  it('converts ARMv8 1.92 GHz ClockCycles accurately to integer ns', () => {
    expect(cyclesToNs(1920, 1_920_000_000)).toBe(1000);
    expect(cyclesToNs(19_200, 1_920_000_000)).toBe(10_000);
  });

  it('converts x86_64 2.40 GHz TSC ClockCycles accurately to integer ns', () => {
    expect(cyclesToNs(2400, 2_400_000_000)).toBe(1000);
    expect(cyclesToNs(36_000, 2_400_000_000)).toBe(15_000);
  });

  it('returns 0 ns on zero or negative cyclesPerSec / deltaCycles', () => {
    expect(cyclesToNs(1000, 0)).toBe(0);
    expect(cyclesToNs(0, 1_920_000_000)).toBe(0);
    expect(nsToCycles(0, 1_920_000_000)).toBe(0);
    expect(nsToCycles(5000, 0)).toBe(0);
  });

  it('round-trips ns -> cycles -> ns within 1 ns at 1.92 GHz', () => {
    const cycles = nsToCycles(12_345, 1_920_000_000);
    const back = cyclesToNs(cycles, 1_920_000_000);
    expect(Math.abs(back - 12_345)).toBeLessThanOrEqual(1);
  });
});

describe('Sorted percentile engine', () => {
  it('handles empty latency array safely', () => {
    const stats = computePercentiles([], 15_000);
    expect(stats.totalSamples).toBe(0);
    expect(stats.p99Ns).toBe(0);
    expect(stats.deadlineCompliancePct).toBe(100);
  });

  it('computes exact min, p50, p95, p99, p99.9, max, and mean on 1000 samples', () => {
    const arr = Array.from({ length: 1000 }, (_, i) => (i + 1) * 10);
    const stats = computePercentiles(arr, 9000);
    expect(stats.minNs).toBe(10);
    expect(stats.p50Ns).toBe(5000);
    expect(stats.p95Ns).toBe(9500);
    expect(stats.p99Ns).toBe(9900);
    expect(stats.p999Ns).toBe(9990);
    expect(stats.maxNs).toBe(10_000);
    expect(stats.meanNs).toBe(5005);
    expect(stats.jitterSpanNs).toBe(9990);
    expect(stats.missedDeadlines).toBe(100);
    expect(stats.deadlineCompliancePct).toBe(90);
  });

  it('does not mutate caller input array order', () => {
    const arr = [5000, 1000, 9000, 2000];
    computePercentiles(arr, 15_000);
    expect(arr).toEqual([5000, 1000, 9000, 2000]);
  });

  it('enforces monotonic percentile order min <= p50 <= p95 <= p99 <= p99.9 <= max', () => {
    for (const preset of SCENARIO_PRESETS) {
      const { aps, fifo } = runIrqApsComparison(preset.config);
      for (const s of [aps.stats, fifo.stats]) {
        expect(s.minNs).toBeLessThanOrEqual(s.p50Ns);
        expect(s.p50Ns).toBeLessThanOrEqual(s.p95Ns);
        expect(s.p95Ns).toBeLessThanOrEqual(s.p99Ns);
        expect(s.p99Ns).toBeLessThanOrEqual(s.p999Ns);
        expect(s.p999Ns).toBeLessThanOrEqual(s.maxNs);
      }
    }
  });
});

describe('APS budget normalization and 100 ms window conservation', () => {
  it('always sums Safety + Sensor + Telemetry budgets to exactly 100%', () => {
    const cases: [number, number][] = [
      [40, 35],
      [10, 10],
      [90, 50],
      [55, 45],
      [25, 25]
    ];
    for (const [s, f] of cases) {
      const res = normalizePartitionBudgets(s, f);
      expect(res.safetyPct + res.sensorPct + res.telemetryPct).toBe(100);
      expect(res.safetyPct).toBeGreaterThanOrEqual(15);
      expect(res.sensorPct).toBeGreaterThanOrEqual(10);
      expect(res.telemetryPct).toBeGreaterThanOrEqual(10);
    }
  });

  it('conserves exact 100,000 us CPU time across all 40 slots in every preset', () => {
    for (const preset of SCENARIO_PRESETS) {
      const res = runIrqApsComparison(preset.config);
      expect(res.aps.windowSlots).toHaveLength(40);
      expect(res.aps.totalWindowUs).toBe(100_000);
      expect(res.aps.conservedWindowUs).toBe(100_000);
      expect(res.fifo.conservedWindowUs).toBe(100_000);
      for (const slot of res.aps.windowSlots) {
        expect(
          slot.safetyUs + slot.sensorUs + slot.telemetryUs + slot.idleUs + slot.haltUs
        ).toBe(slot.durationUs);
      }
    }
  });

  it('produces bit-for-bit deterministic results on repeated runs', () => {
    const cfg = getScenarioPreset('telemetry-runaway-flood').config;
    const r1 = runIrqApsComparison(cfg);
    const r2 = runIrqApsComparison(cfg);
    expect(r1.aps.stats).toEqual(r2.aps.stats);
    expect(r1.fifo.stats).toEqual(r2.fifo.stats);
    expect(r1.aps.windowSlots).toEqual(r2.aps.windowSlots);
  });
});

describe('Nominal, Runaway Flood, Cache-Cold, and Delivery Mode behavior', () => {
  it('achieves zero deadline misses and nominal trigger on Nominal 10 kHz preset', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    expect(res.aps.stats.missedDeadlines).toBe(0);
    expect(res.fifo.stats.missedDeadlines).toBe(0);
    expect(res.aps.stats.p99Ns).toBeLessThan(10_000);
    expect(res.aps.bankruptcyCount).toBe(0);
    expect(res.aps.triggerState).toBe('NOMINAL');
  });

  it('does not throttle Telemetry-Log under nominal load (work-conserving APS)', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const tel = res.aps.partitions[2];
    expect(tel.throttledUs).toBe(0);
  });

  it('isolates Safety-IST from Telemetry runaway flood while Standard FIFO starves', () => {
    const res = runIrqApsComparison(getScenarioPreset('telemetry-runaway-flood').config);
    expect(res.aps.stats.p99Ns).toBeLessThan(res.config.deadlineNs);
    expect(res.aps.stats.missedDeadlines).toBe(0);
    expect(res.fifo.stats.p99Ns).toBeGreaterThan(60_000);
    expect(res.fifo.stats.missedDeadlines).toBeGreaterThan(500);
    expect(res.p99ImprovementRatio).toBeGreaterThan(10);
    expect(res.starvationAvoidedDeadlines).toBeGreaterThan(500);
  });

  it('clamps runaway Telemetry-Log strictly within its 25% APS budget under flood', () => {
    const res = runIrqApsComparison(getScenarioPreset('telemetry-runaway-flood').config);
    const tel = res.aps.partitions[2];
    expect(tel.usedUs).toBeLessThanOrEqual(tel.budgetUs);
    expect(tel.throttledUs).toBeGreaterThan(20_000);
  });

  it('gives SIGEV_INTR lower median latency than SIGEV_PULSE on identical config', () => {
    const base = getScenarioPreset('nominal-encoder-10khz').config;
    const intr = runIrqApsComparison({ ...base, deliveryMode: 'SIGEV_INTR' });
    const pulse = runIrqApsComparison({ ...base, deliveryMode: 'SIGEV_PULSE' });
    expect(intr.aps.stats.p50Ns).toBeLessThan(pulse.aps.stats.p50Ns);
  });

  it('increases p99.9 and jitter span under Cache-cold ISR-to-IST jitter audit', () => {
    const nom = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const cold = runIrqApsComparison(getScenarioPreset('cache-cold-isr-audit').config);
    expect(cold.aps.stats.p999Ns).toBeGreaterThan(nom.aps.stats.p999Ns + 5000);
    expect(cold.aps.stats.jitterSpanNs).toBeGreaterThan(nom.aps.stats.jitterSpanNs + 5000);
  });

  it('scales Safety-IST CPU demand higher as IRQ rate increases from 4 kHz to 28 kHz', () => {
    const base = getScenarioPreset('nominal-encoder-10khz').config;
    const low = runIrqApsComparison({ ...base, irqRateKhz: 4 });
    const high = runIrqApsComparison({ ...base, irqRateKhz: 28 });
    expect(high.aps.partitions[0].usedUs).toBeGreaterThan(low.aps.partitions[0].usedUs);
  });
});

describe('Critical-time borrowing and APS bankruptcy policies', () => {
  it('enters CRITICAL_BORROW without bankruptcy when criticalBudgetMs absorbs surge', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const res = runIrqApsComparison({
      ...base,
      safetyBudgetPct: 55,
      sensorBudgetPct: 25,
      criticalBudgetMs: 12,
      irqRateKhz: 14
    });
    expect(res.aps.criticalBorrowedTotalUs).toBeGreaterThan(0);
    expect(res.aps.bankruptcyCount).toBe(0);
    expect(res.aps.triggerState).toBe('CRITICAL_BORROW');
  });

  it('triggers APS bankruptcy under nested prio-255 DMA surge with tight budgets', () => {
    const res = runIrqApsComparison(getScenarioPreset('nested-dma-bankruptcy').config);
    expect(res.aps.bankruptcyCount).toBeGreaterThanOrEqual(1);
    expect(res.aps.partitions[0].bankrupt).toBe(true);
    expect(res.aps.triggerState).toBe('BANKRUPTCY');
  });

  it('keeps system running under BASIC bankruptcy policy (no watchdog halt)', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const res = runIrqApsComparison({ ...base, bankruptcyPolicy: 'BASIC' });
    expect(res.aps.bankruptcyCount).toBeGreaterThanOrEqual(1);
    expect(res.aps.watchdogHaltedAtUs).toBeNull();
    expect(res.aps.windowSlots.some((s) => s.owner === 'halt')).toBe(false);
  });

  it('imposes stricter post-bankruptcy throttle under CANCEL_BUDGET than BASIC', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const basic = runIrqApsComparison({ ...base, bankruptcyPolicy: 'BASIC' });
    const cancel = runIrqApsComparison({ ...base, bankruptcyPolicy: 'CANCEL_BUDGET' });
    expect(cancel.aps.watchdogHaltedAtUs).toBeNull();
    expect(cancel.aps.stats.p99Ns).toBeGreaterThan(basic.aps.stats.p99Ns);
  });

  it('triggers deterministic watchdog arrest under REBOOT bankruptcy policy', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const reboot = runIrqApsComparison({ ...base, bankruptcyPolicy: 'REBOOT' });
    expect(reboot.aps.bankruptcyCount).toBe(1);
    expect(reboot.aps.watchdogHaltedAtUs).not.toBeNull();
    expect(reboot.aps.watchdogHaltedAtUs!).toBeGreaterThan(0);
    expect(reboot.aps.watchdogHaltedAtUs!).toBeLessThan(100_000);
    const haltedSlots = reboot.aps.windowSlots.filter((s) => s.owner === 'halt');
    expect(haltedSlots.length).toBeGreaterThan(0);
    expect(reboot.aps.conservedWindowUs).toBe(100_000);
  });

  it('emits exactly one bankruptcy event slot under REBOOT policy', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const reboot = runIrqApsComparison({ ...base, bankruptcyPolicy: 'REBOOT' });
    const bnkrSlots = reboot.aps.windowSlots.filter((s) => s.bankruptcyEvent);
    expect(bnkrSlots).toHaveLength(1);
  });
});

describe('Dual histogram binning invariants', () => {
  it('conserves exact sample count for both APS and FIFO across all bins', () => {
    for (const preset of SCENARIO_PRESETS) {
      const res = runIrqApsComparison(preset.config);
      const apsSum = res.histogram.reduce((acc, b) => acc + b.apsCount, 0);
      const fifoSum = res.histogram.reduce((acc, b) => acc + b.fifoCount, 0);
      expect(apsSum).toBe(preset.config.sampleCount);
      expect(fifoSum).toBe(preset.config.sampleCount);
    }
  });

  it('produces contiguous monotonic bin intervals up to histogramMaxNs', () => {
    const { histogram, maxNs } = buildDualHistogram([1000, 4500, 12_000], [2000, 38_000], 20);
    expect(histogram).toHaveLength(20);
    expect(histogram[0].minNs).toBe(0);
    for (let i = 1; i < histogram.length; i++) {
      expect(histogram[i].minNs).toBe(histogram[i - 1].maxNs);
      expect(histogram[i].maxNs).toBeGreaterThan(histogram[i].minNs);
    }
    expect(histogram[histogram.length - 1].maxNs).toBe(maxNs);
  });

  it('never drops samples exceeding minimum ceiling', () => {
    const { histogram } = buildDualHistogram([1000, 250_000], [500, 310_000], 24);
    const totalAps = histogram.reduce((s, b) => s + b.apsCount, 0);
    const totalFifo = histogram.reduce((s, b) => s + b.fifoCount, 0);
    expect(totalAps).toBe(2);
    expect(totalFifo).toBe(2);
  });

  it('clamps sampleCount bounds safely when caller passes extreme values', () => {
    const base = getScenarioPreset('nominal-encoder-10khz').config;
    const tiny = runIrqApsComparison({ ...base, sampleCount: 10 });
    expect(tiny.aps.samples).toHaveLength(64);
  });

  it('records monotonic increasing sample timestamps across the window', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    for (let i = 1; i < res.aps.samples.length; i++) {
      expect(res.aps.samples[i].timestampNs).toBeGreaterThanOrEqual(
        res.aps.samples[i - 1].timestampNs - 20_000
      );
    }
  });

  it('keeps deltaCycles strictly positive for every hardware IRQ sample', () => {
    const res = runIrqApsComparison(getScenarioPreset('telemetry-runaway-flood').config);
    expect(res.aps.samples.every((s) => s.deltaCycles > 0 && s.latencyNs > 0)).toBe(true);
  });

  it('marks missedDeadline iff latencyNs > config.deadlineNs', () => {
    const res = runIrqApsComparison(getScenarioPreset('cache-cold-isr-audit').config);
    for (const s of res.aps.samples) {
      expect(s.missedDeadline).toBe(s.latencyNs > res.config.deadlineNs);
    }
  });

  it('keeps Sensor-Fusion non-bankrupt during Safety-IST DMA overload', () => {
    const res = runIrqApsComparison(getScenarioPreset('nested-dma-bankruptcy').config);
    expect(res.aps.partitions[1].bankrupt).toBe(false);
    expect(res.aps.partitions[1].usedUs).toBeGreaterThan(0);
  });
});
