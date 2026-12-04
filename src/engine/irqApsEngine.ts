import type {
  ApsWindowSlot,
  ComparisonResult,
  HistogramBin,
  IrqSample,
  PartitionTelemetry,
  PercentileStats,
  SchedulerRunResult,
  SimulationConfig,
  TriggerState,
  WindowSlotOwner
} from './types';

/**
 * Deterministic xorshift32 PRNG — guarantees identical outputs across runs/hosts
 */
export function createPrng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

/**
 * Exact integer ClockCycles() conversion matching qirq_cycles_to_ns() in qnx_irqbench.h
 */
export function cyclesToNs(deltaCycles: number, cyclesPerSec: number): number {
  if (cyclesPerSec <= 0 || deltaCycles <= 0) return 0;
  const num = BigInt(Math.trunc(deltaCycles)) * 1_000_000_000n;
  const den = BigInt(Math.trunc(cyclesPerSec));
  return Number(num / den);
}

export function nsToCycles(ns: number, cyclesPerSec: number): number {
  if (cyclesPerSec <= 0 || ns <= 0) return 0;
  const num = BigInt(Math.trunc(ns)) * BigInt(Math.trunc(cyclesPerSec));
  return Number((num + 500_000_000n) / 1_000_000_000n);
}

/**
 * Exact sorted percentile index matching percentile_sorted_u64() in qnx_irqbench.c
 */
export function computePercentiles(
  latenciesNs: number[],
  deadlineNs: number
): PercentileStats {
  const n = latenciesNs.length;
  if (n === 0) {
    return {
      minNs: 0,
      p50Ns: 0,
      p95Ns: 0,
      p99Ns: 0,
      p999Ns: 0,
      maxNs: 0,
      meanNs: 0,
      jitterSpanNs: 0,
      totalSamples: 0,
      missedDeadlines: 0,
      deadlineCompliancePct: 100
    };
  }

  const sorted = [...latenciesNs].sort((a, b) => a - b);
  let sum = 0;
  let missed = 0;
  for (let i = 0; i < n; i++) {
    sum += sorted[i];
    if (sorted[i] > deadlineNs) {
      missed++;
    }
  }

  const pick = (permille: number): number => {
    const idx = Math.min(n - 1, Math.floor(((n - 1) * permille) / 1000));
    return sorted[idx];
  };

  const minNs = sorted[0];
  const maxNs = sorted[n - 1];
  const compliance = Math.round(((n - missed) / n) * 10000) / 100;

  return {
    minNs,
    p50Ns: pick(500),
    p95Ns: pick(950),
    p99Ns: pick(990),
    p999Ns: pick(999),
    maxNs,
    meanNs: Math.trunc(sum / n),
    jitterSpanNs: maxNs - minNs,
    totalSamples: n,
    missedDeadlines: missed,
    deadlineCompliancePct: compliance
  };
}

export function normalizePartitionBudgets(
  safetyBudgetPct: number,
  sensorBudgetPct: number
): { safetyPct: number; sensorPct: number; telemetryPct: number } {
  const safetyPct = Math.max(15, Math.min(70, Math.round(safetyBudgetPct)));
  const maxSensor = Math.max(10, 90 - safetyPct);
  const sensorPct = Math.max(10, Math.min(maxSensor, Math.round(sensorBudgetPct)));
  const telemetryPct = 100 - safetyPct - sensorPct;
  return { safetyPct, sensorPct, telemetryPct };
}

function simulateWindowAndSamples(
  config: SimulationConfig,
  scheduler: 'APS' | 'FIFO'
): SchedulerRunResult {
  const rng = createPrng(config.seed ^ (scheduler === 'APS' ? 0x11a511a5 : 0x55f1f055));
  const { safetyPct, sensorPct, telemetryPct } = normalizePartitionBudgets(
    config.safetyBudgetPct,
    config.sensorBudgetPct
  );

  const windowUs = Math.max(10, Math.round(config.windowMs)) * 1000; // Default 100,000 us
  const slotCount = 40;
  const slotUs = Math.trunc(windowUs / slotCount); // 2,500 us per slot
  const actualWindowUs = slotCount * slotUs;

  const safetyBudgetUs = Math.trunc((actualWindowUs * safetyPct) / 100);
  const sensorBudgetUs = Math.trunc((actualWindowUs * sensorPct) / 100);
  const telemetryBudgetUs = actualWindowUs - safetyBudgetUs - sensorBudgetUs;
  const criticalBudgetUs = Math.max(0, Math.round(config.criticalBudgetMs)) * 1000;

  // Base per-slot demand (us) for each partition across the 100 ms window
  // Safety-IST demand scales with IRQ rate and nested DMA burst load
  const safetyDemandPerSlotBase = Math.trunc(
    380 + config.irqRateKhz * 26 + (config.nestedDmaBurst ? 560 : 0)
  );
  const sensorDemandPerSlotBase = 760;
  const telemetryDemandPerSlotBase = config.telemetryFlood ? 1950 : 480;

  let safetyUsedUs = 0;
  let sensorUsedUs = 0;
  let telemetryUsedUs = 0;
  let criticalUsedUs = 0;
  let telemetryThrottledUs = 0;
  let bankruptcyCount = 0;
  let isBankrupt = false;
  let watchdogHaltedAtUs: number | null = null;

  const windowSlots: ApsWindowSlot[] = [];
  const slotBankruptMap: boolean[] = [];
  const slotCriticalMap: boolean[] = [];
  const slotContentionNs: number[] = [];

  for (let s = 0; s < slotCount; s++) {
    const startUs = s * slotUs;

    // If REBOOT bankruptcy already halted the system, mark remainder of window as watchdog halt
    if (watchdogHaltedAtUs !== null) {
      windowSlots.push({
        slotIndex: s,
        startUs,
        durationUs: slotUs,
        owner: 'halt',
        safetyUs: 0,
        sensorUs: 0,
        telemetryUs: 0,
        idleUs: 0,
        haltUs: slotUs,
        criticalBorrowedUs: 0,
        bankruptcyEvent: false,
        throttledTelemetryUs: 0
      });
      slotBankruptMap.push(true);
      slotCriticalMap.push(false);
      slotContentionNs.push(95_000);
      continue;
    }

    // Periodic burst modulation inside the 100 ms window
    const burstWave = config.nestedDmaBurst && s >= 8 && s <= 29 ? 460 : 0;
    const jitterUs = Math.trunc((rng() - 0.5) * 90);
    const safetyWant = Math.max(120, safetyDemandPerSlotBase + burstWave + jitterUs);
    const sensorWant = Math.max(100, sensorDemandPerSlotBase + Math.trunc((rng() - 0.5) * 60));
    const telemetryWant = Math.max(80, telemetryDemandPerSlotBase + Math.trunc((rng() - 0.5) * 100));

    let slotSafety = 0;
    let slotSensor = 0;
    let slotTelemetry = 0;
    let slotIdle = 0;
    let slotCritBorrow = 0;
    let slotBankruptcy = false;
    let slotThrottled = 0;
    let remaining = slotUs;

    if (scheduler === 'APS') {
      // 1. Safety-IST runs first up to normal budget, then borrows critical time if needed
      const normalSafetyHeadroom = Math.max(0, safetyBudgetUs - safetyUsedUs);
      if (safetyWant <= normalSafetyHeadroom) {
        slotSafety = Math.min(remaining, safetyWant);
      } else {
        const normalPart = Math.min(remaining, normalSafetyHeadroom);
        const overflowWant = safetyWant - normalPart;
        const critHeadroom = Math.max(0, criticalBudgetUs - criticalUsedUs);

        if (!isBankrupt && overflowWant > 0) {
          if (overflowWant <= critHeadroom) {
            slotCritBorrow = Math.min(remaining - normalPart, overflowWant);
            slotSafety = normalPart + slotCritBorrow;
          } else {
            // Exhausted critical budget -> APS Bankruptcy triggered!
            const critConsumed = Math.min(remaining - normalPart, critHeadroom);
            slotCritBorrow = critConsumed;
            slotBankruptcy = true;
            isBankrupt = true;
            bankruptcyCount++;

            if (config.bankruptcyPolicy === 'REBOOT') {
              slotSafety = normalPart + critConsumed;
              watchdogHaltedAtUs = startUs + slotSafety;
            } else if (config.bankruptcyPolicy === 'CANCEL_BUDGET') {
              // Zero critical budget; Safety-IST gets only leftover spare after others
              slotSafety = normalPart + critConsumed;
            } else {
              // BASIC: drops to normal priority, throttled share
              slotSafety = Math.min(
                remaining,
                normalPart + critConsumed + Math.trunc((overflowWant - critConsumed) * 0.35)
              );
            }
          }
        } else {
          // Already bankrupt earlier in this window
          const postBnkrFactor = config.bankruptcyPolicy === 'CANCEL_BUDGET' ? 0.25 : 0.45;
          slotSafety = Math.min(
            remaining,
            normalPart + Math.trunc(overflowWant * postBnkrFactor)
          );
        }
      }
      remaining -= slotSafety;

      if (watchdogHaltedAtUs !== null) {
        const haltUs = remaining;
        safetyUsedUs += slotSafety;
        criticalUsedUs += slotCritBorrow;
        windowSlots.push({
          slotIndex: s,
          startUs,
          durationUs: slotUs,
          owner: 'halt',
          safetyUs: slotSafety,
          sensorUs: 0,
          telemetryUs: 0,
          idleUs: 0,
          haltUs,
          criticalBorrowedUs: slotCritBorrow,
          bankruptcyEvent: true,
          throttledTelemetryUs: 0
        });
        slotBankruptMap.push(true);
        slotCriticalMap.push(slotCritBorrow > 0);
        slotContentionNs.push(88_000);
        continue;
      }

      // 2. Sensor-Fusion guaranteed up to its budget
      const sensorHeadroom = Math.max(0, sensorBudgetUs - sensorUsedUs);
      slotSensor = Math.min(remaining, Math.min(sensorWant, Math.max(sensorHeadroom, 180)));
      remaining -= slotSensor;

      // 3. Telemetry-Log strictly clamped to its APS budget when system is under contention
      const telHeadroom = Math.max(0, telemetryBudgetUs - telemetryUsedUs);
      if (config.telemetryFlood) {
        const allowedTel = Math.min(remaining, telHeadroom);
        slotTelemetry = Math.min(telemetryWant, allowedTel);
        slotThrottled = Math.max(0, telemetryWant - slotTelemetry);
      } else {
        // Free-time sharing when system is underloaded (authentic QNX APS work-conserving rule)
        slotTelemetry = Math.min(remaining, telemetryWant);
      }
      remaining -= slotTelemetry;
      slotIdle = Math.max(0, remaining);

      // Compute scheduler contention delay for IRQs landing in this slot under APS
      let contention = 0;
      if (slotThrottled > 0) {
        // Minor partition-switch preemption check (~450-1100 ns), zero starvation
        contention += 520 + Math.trunc(rng() * 580);
      }
      if (slotCritBorrow > 0 && !isBankrupt) {
        contention += 1400 + Math.trunc(rng() * 900);
      }
      if (isBankrupt) {
        contention +=
          config.bankruptcyPolicy === 'CANCEL_BUDGET'
            ? 24_000 + Math.trunc(rng() * 14_000)
            : 16_500 + Math.trunc(rng() * 10_000);
      }
      slotContentionNs.push(contention);
    } else {
      // Standard SCHED_FIFO (no APS partition isolation)
      if (config.telemetryFlood) {
        // Runaway equal/higher-prio Telemetry-Log thread monopolizes CPU cycles before yielding
        slotTelemetry = Math.min(remaining, telemetryWant);
        remaining -= slotTelemetry;
        slotSafety = Math.min(remaining, safetyWant);
        remaining -= slotSafety;
        slotSensor = Math.min(remaining, sensorWant);
        remaining -= slotSensor;
        slotIdle = Math.max(0, remaining);

        // Severe starvation queue delay when Telemetry-Log saturates the slot
        const floodRatio = slotTelemetry / slotUs;
        const starveNs = Math.trunc(
          28_000 + floodRatio * 74_000 + rng() * 34_000 + (config.nestedDmaBurst ? 22_000 : 0)
        );
        slotContentionNs.push(starveNs);
      } else {
        slotSafety = Math.min(remaining, safetyWant);
        remaining -= slotSafety;
        slotSensor = Math.min(remaining, sensorWant);
        remaining -= slotSensor;
        slotTelemetry = Math.min(remaining, telemetryWant);
        remaining -= slotTelemetry;
        slotIdle = Math.max(0, remaining);
        slotContentionNs.push(config.nestedDmaBurst ? 9_200 + Math.trunc(rng() * 14_000) : 0);
      }
    }

    safetyUsedUs += slotSafety;
    sensorUsedUs += slotSensor;
    telemetryUsedUs += slotTelemetry;
    criticalUsedUs += slotCritBorrow;
    telemetryThrottledUs += slotThrottled;

    let owner: WindowSlotOwner = 'idle';
    if (slotSafety >= slotSensor && slotSafety >= slotTelemetry && slotSafety >= slotIdle) {
      owner = 'safety';
    } else if (slotSensor >= slotTelemetry && slotSensor >= slotIdle) {
      owner = 'sensor';
    } else if (slotTelemetry >= slotIdle) {
      owner = 'telemetry';
    }

    windowSlots.push({
      slotIndex: s,
      startUs,
      durationUs: slotUs,
      owner,
      safetyUs: slotSafety,
      sensorUs: slotSensor,
      telemetryUs: slotTelemetry,
      idleUs: slotIdle,
      haltUs: 0,
      criticalBorrowedUs: slotCritBorrow,
      bankruptcyEvent: slotBankruptcy,
      throttledTelemetryUs: slotThrottled
    });
    slotBankruptMap.push(isBankrupt);
    slotCriticalMap.push(slotCritBorrow > 0);
  }

  // Generate exact IRQ-to-IST nanosecond samples mapped across the 100 ms window
  const sampleCount = Math.max(64, Math.min(4096, Math.round(config.sampleCount)));
  const periodNs = Math.trunc((actualWindowUs * 1000) / sampleCount);
  const deliveryBaseNs = config.deliveryMode === 'SIGEV_INTR' ? 1480 : 1890;

  const samples: IrqSample[] = [];
  const rawLatencies: number[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const slotIdx = Math.min(slotCount - 1, Math.floor((i * slotCount) / sampleCount));
    const arrivalNs = i * periodNs;

    // Hardware GIC/APIC entry + ISR-to-IST dispatch base
    const gicAckNs = 440 + Math.trunc(rng() * 260);
    // Right-skewed microkernel context-switch noise (deterministic Box-like sum)
    const u1 = rng();
    const u2 = rng();
    const microkernelJitterNs = Math.trunc((u1 * u1) * 1650 + u2 * 540);

    // Rate pressure (bus / spinlock contention scales modestly with kHz)
    const ratePressureNs = Math.trunc(config.irqRateKhz * 42);

    // Cache-cold ISR->IST TLB & L2 eviction spikes (periodic cold windows)
    let cacheColdNs = 0;
    if (config.cacheColdJitter) {
      const isColdBurst = i % 19 === 0 || i % 37 === 0;
      cacheColdNs = isColdBurst
        ? 6_400 + Math.trunc(rng() * 5_800)
        : 1_150 + Math.trunc(rng() * 1_400);
    }

    // Nested Priority-255 DMA burst preemption spikes
    let dmaPreemptNs = 0;
    if (config.nestedDmaBurst && slotIdx >= 8 && slotIdx <= 29) {
      const isDmaHit = i % 7 === 0 || i % 11 === 0;
      dmaPreemptNs = isDmaHit ? 4_800 + Math.trunc(rng() * 5_400) : 950 + Math.trunc(rng() * 1_100);
    }

    const schedDelayNs = slotContentionNs[slotIdx] ?? 0;
    const rawNs =
      gicAckNs +
      deliveryBaseNs +
      microkernelJitterNs +
      ratePressureNs +
      cacheColdNs +
      dmaPreemptNs +
      schedDelayNs;

    // Quantize through hardware ClockCycles() -> ns integer math
    const deltaCycles = nsToCycles(rawNs, config.cyclesPerSec);
    const quantizedNs = cyclesToNs(deltaCycles, config.cyclesPerSec);

    rawLatencies.push(quantizedNs);
    samples.push({
      index: i,
      timestampNs: arrivalNs + quantizedNs,
      deltaCycles,
      latencyNs: quantizedNs,
      missedDeadline: quantizedNs > config.deadlineNs,
      borrowedCritical: scheduler === 'APS' && (slotCriticalMap[slotIdx] ?? false),
      bankruptcyTriggered: scheduler === 'APS' && (slotBankruptMap[slotIdx] ?? false)
    });
  }

  const stats = computePercentiles(rawLatencies, config.deadlineNs);

  // Verify exact conservation of CPU microseconds across all 40 slots
  let conservedWindowUs = 0;
  for (const slot of windowSlots) {
    conservedWindowUs += slot.safetyUs + slot.sensorUs + slot.telemetryUs + slot.idleUs + slot.haltUs;
  }

  const partitions: PartitionTelemetry[] = [
    {
      id: 0,
      name: 'Safety-IST',
      budgetPct: safetyPct,
      budgetUs: safetyBudgetUs,
      usedUs: safetyUsedUs,
      usedPct: Math.round((safetyUsedUs / actualWindowUs) * 1000) / 10,
      criticalBudgetUs,
      criticalUsedUs,
      throttledUs: 0,
      bankrupt: bankruptcyCount > 0
    },
    {
      id: 1,
      name: 'Sensor-Fusion',
      budgetPct: sensorPct,
      budgetUs: sensorBudgetUs,
      usedUs: sensorUsedUs,
      usedPct: Math.round((sensorUsedUs / actualWindowUs) * 1000) / 10,
      criticalBudgetUs: 4000,
      criticalUsedUs: 0,
      throttledUs: 0,
      bankrupt: false
    },
    {
      id: 2,
      name: 'Telemetry-Log',
      budgetPct: telemetryPct,
      budgetUs: telemetryBudgetUs,
      usedUs: telemetryUsedUs,
      usedPct: Math.round((telemetryUsedUs / actualWindowUs) * 1000) / 10,
      criticalBudgetUs: 0,
      criticalUsedUs: 0,
      throttledUs: telemetryThrottledUs,
      bankrupt: false
    }
  ];

  let triggerState: TriggerState = 'NOMINAL';
  if (bankruptcyCount > 0) {
    triggerState = 'BANKRUPTCY';
  } else if (criticalUsedUs > 0) {
    triggerState = 'CRITICAL_BORROW';
  }

  return {
    scheduler,
    samples,
    stats,
    partitions,
    windowSlots,
    totalWindowUs: actualWindowUs,
    conservedWindowUs,
    bankruptcyCount,
    criticalBorrowedTotalUs: criticalUsedUs,
    watchdogHaltedAtUs,
    triggerState
  };
}

export function buildDualHistogram(
  apsLatencies: number[],
  fifoLatencies: number[],
  binCount = 28
): { histogram: HistogramBin[]; maxNs: number } {
  let maxVal = 16_000;
  for (const v of apsLatencies) if (v > maxVal) maxVal = v;
  for (const v of fifoLatencies) if (v > maxVal) maxVal = v;

  // Round ceiling to clean oscilloscope graticule step (nearest 5,000 ns)
  const ceilingNs = Math.ceil(maxVal / 5000) * 5000;
  const binWidth = Math.max(100, Math.ceil(ceilingNs / binCount));

  const bins: HistogramBin[] = [];
  for (let i = 0; i < binCount; i++) {
    bins.push({
      binIndex: i,
      minNs: i * binWidth,
      maxNs: (i + 1) * binWidth,
      apsCount: 0,
      fifoCount: 0
    });
  }

  for (const v of apsLatencies) {
    const idx = Math.min(binCount - 1, Math.floor(v / binWidth));
    bins[idx].apsCount++;
  }
  for (const v of fifoLatencies) {
    const idx = Math.min(binCount - 1, Math.floor(v / binWidth));
    bins[idx].fifoCount++;
  }

  return { histogram: bins, maxNs: binWidth * binCount };
}

export function runIrqApsComparison(config: SimulationConfig): ComparisonResult {
  const aps = simulateWindowAndSamples(config, 'APS');
  const fifo = simulateWindowAndSamples(config, 'FIFO');

  const { histogram, maxNs } = buildDualHistogram(
    aps.samples.map((s) => s.latencyNs),
    fifo.samples.map((s) => s.latencyNs),
    28
  );

  const p99ReductionNs = Math.max(0, fifo.stats.p99Ns - aps.stats.p99Ns);
  const p99ImprovementRatio =
    aps.stats.p99Ns > 0
      ? Math.round((fifo.stats.p99Ns / aps.stats.p99Ns) * 100) / 100
      : 1;
  const starvationAvoidedDeadlines = Math.max(
    0,
    fifo.stats.missedDeadlines - aps.stats.missedDeadlines
  );

  return {
    config,
    aps,
    fifo,
    histogram,
    histogramMaxNs: maxNs,
    p99ReductionNs,
    p99ImprovementRatio,
    starvationAvoidedDeadlines
  };
}
