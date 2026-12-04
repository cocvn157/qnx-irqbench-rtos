import type { CodelabModule } from './types';

export const CODELAB_MODULES: CodelabModule[] = [
  {
    id: 'interrupt-attach-event',
    index: 1,
    title: 'Event-only ISR dispatch with InterruptAttachEvent',
    durationMin: 8,
    qnxApiFocus: [
      'ThreadCtl(_NTO_TCTL_IO, 0)',
      'InterruptAttachEvent()',
      'SIGEV_INTR / SIGEV_PULSE',
      'InterruptUnmask()'
    ],
    summary:
      'Replace legacy kernel-mode ISRs with microkernel-safe Interrupt Service Threads (ISTs) that mask, signal, and re-arm hardware vectors deterministically.',
    objective:
      'Understand why QNX Neutrino 8.0 favors InterruptAttachEvent() over InterruptAttach() and how SIGEV_INTR compares to SIGEV_PULSE under 10 kHz motor-encoder loads.',
    technicalDeepDive: [
      'Before attaching a hardware vector, the IST thread requests I/O privilege with ThreadCtl(_NTO_TCTL_IO, 0) and pins itself to a real-time SCHED_FIFO priority (such as priority 63).',
      'InterruptAttachEvent() lets the kernel acknowledge and auto-mask the hardware IRQ line, then deliver a struct sigevent without executing arbitrary user C code inside interrupt context. This keeps kernel interrupt-lock windows minimal and predictable.',
      'SIGEV_INTR paired with InterruptWait_r() yields the shortest single-thread wake path (~1.48 us nominal), while SIGEV_PULSE with ChannelCreate(_NTO_CHF_FIXED_PRIORITY) and MsgReceivePulse() allows one IST to multiplex several IRQ vectors and watchdog pulses cleanly.',
      'Calling InterruptUnmask(irq_vector, intr_id) with _NTO_INTR_FLAGS_TRK_MSK tracks nested mask counts so the line is only re-armed once the IST finishes reading hardware status registers.'
    ],
    codeSnippetTitle: 'qnx_target/qnx_irqbench.c — Event-only IST loop',
    codeSnippet: `ThreadCtl(_NTO_TCTL_IO, 0);

struct sigevent intr_event;
SIGEV_PULSE_INIT(&intr_event, coid, cfg->ist_priority, QIRQ_PULSE_CODE_IRQ, 0);

int intr_id = InterruptAttachEvent(cfg->irq_vector, &intr_event, _NTO_INTR_FLAGS_TRK_MSK);
for (uint32_t i = 0; i < cfg->sample_count; ++i) {
    struct _pulse pulse;
    MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL);
    /* Sample hardware registers and timestamp with ClockCycles() */
    InterruptUnmask(cfg->irq_vector, intr_id);
}`,
    shellCommandTitle: 'Cross-compile for QNX 8.0 aarch64le with qcc',
    shellCommand:
      'qcc -Vgcc_ntoaarch64le -std=c11 -O2 -Wall -Wextra -Werror -D_QNX_SOURCE -o qnx_irqbench_aarch64le qnx_target/qnx_irqbench.c',
    workbenchPresetId: 'nominal-encoder-10khz',
    workbenchCue: 'Load Nominal 10 kHz preset and toggle SIGEV_INTR vs SIGEV_PULSE to measure the wake-path delta.',
    quiz: {
      prompt:
        'Why does QNX Neutrino 8.0 recommend InterruptAttachEvent() instead of running complex hardware parsing inside InterruptAttach()?',
      options: [
        'It eliminates user code inside interrupt context, keeping kernel interrupt-lock latency minimal and bounded',
        'It disables hardware masking so interrupts can re-enter recursively without InterruptUnmask()',
        'It moves the interrupt handler into SCHED_OTHER time-sharing mode automatically'
      ],
      correctIndex: 0,
      explanation:
        'InterruptAttachEvent() lets the Neutrino microkernel auto-mask the IRQ and emit a lightweight sigevent directly to a prioritized IST, preventing long interrupt-disabled windows and memory-safety hazards.'
    }
  },
  {
    id: 'clockcycles-jitter-measurement',
    index: 2,
    title: 'Sub-microsecond jitter telemetry with ClockCycles',
    durationMin: 7,
    qnxApiFocus: [
      'ClockCycles()',
      'SYSPAGE_ENTRY(qtime)->cycles_per_sec',
      '__uint128_t scaling',
      'Sorted p99 / p99.9'
    ],
    summary:
      'Read free-running CPU cycle counters without syscall overhead and convert cycle deltas to exact integer nanoseconds to isolate cache-cold outliers.',
    objective:
      'Eliminate floating-point rounding drift and syscall overhead when capturing p50, p95, p99, and p99.9 ISR-to-IST dispatch latencies.',
    technicalDeepDive: [
      'Calling clock_gettime(CLOCK_MONOTONIC) inside a tight 10–25 kHz IST loop can distort the very latency being measured. ClockCycles() compiles down to a single hardware counter read (CNTVCT_EL0 on ARMv8 or RDTSC on x86_64).',
      'Multiply delta_cycles by 1,000,000,000 using 128-bit integer arithmetic before dividing by SYSPAGE_ENTRY(qtime)->cycles_per_sec. This prevents 64-bit overflow on long runs while preserving exact single-nanosecond quantization.',
      'Mean latency hides safety failures. Real-time certification audits sorted p99, p99.9, and max latency alongside total deadline misses against the hard IST deadline (15,000 ns in this bench).',
      'Periodic L1/L2 instruction and TLB evictions appear as a secondary right-tail lobe in the latency histogram even when CPU utilization stays under 50%.'
    ],
    codeSnippetTitle: 'qnx_target/qnx_irqbench.h — Overflow-safe cycle-to-ns helper',
    codeSnippet: `static inline uint64_t qirq_cycles_to_ns(uint64_t delta_cycles, uint64_t cycles_per_sec) {
    if (cycles_per_sec == 0ULL) return 0ULL;
    return (uint64_t)(((__uint128_t)delta_cycles * 1000000000ULL) / cycles_per_sec);
}

const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
const uint64_t t0  = ClockCycles();
/* Wait for IRQ event */
const uint64_t ns  = qirq_cycles_to_ns(ClockCycles() - t0, cps);`,
    shellCommandTitle: 'Inspect hardware clock frequency and run SIGEV_INTR probe on target',
    shellCommand: 'pidin syspage=qtime && ./qnx_irqbench_aarch64le --intr',
    workbenchPresetId: 'cache-cold-isr-audit',
    workbenchCue: 'Load Cache-cold audit preset to inspect how L1/L2 eviction bursts stretch p99.9 and max ns.',
    quiz: {
      prompt:
        'Which syspage field converts raw ClockCycles() deltas into nanoseconds on QNX Neutrino 8.0?',
      options: [
        'SYSPAGE_ENTRY(cpuinfo)->speed',
        'SYSPAGE_ENTRY(qtime)->cycles_per_sec',
        'SYSPAGE_ENTRY(system_private)->boot_time'
      ],
      correctIndex: 1,
      explanation:
        'SYSPAGE_ENTRY(qtime)->cycles_per_sec exposes the exact tick rate of the ClockCycles() hardware counter (for example 1.92 GHz ARM generic timer or 2.40 GHz TSC).'
    }
  },
  {
    id: 'aps-partition-budgets',
    index: 3,
    title: 'Adaptive Partitioning Scheduler (APS) CPU guarantees',
    durationMin: 10,
    qnxApiFocus: [
      'SchedCtl(SCHED_APS_SET_PARMS)',
      'SCHED_APS_CREATE_PARTITION',
      'SCHED_APS_JOIN_PARTITION',
      'SCHED_APS_QUERY_PARTITION'
    ],
    summary:
      'Isolate Safety-IST from runaway logging or network floods using QNX 100 ms sliding-window CPU budgets while keeping free-time work conservation.',
    objective:
      'Compare standard SCHED_FIFO starvation against APS budget enforcement when Telemetry-Log enters a runaway high-priority loop.',
    technicalDeepDive: [
      'Under pure priority-driven SCHED_FIFO, a single misconfigured or runaway thread at equal or higher priority than an IST can monopolize the CPU indefinitely, pushing wake latencies past 100 us and violating hard deadlines.',
      'QNX Adaptive Partitioning Scheduler (APS) divides CPU time across named partitions over a configurable averaging window (default 100 ms): Safety-IST (40%), Sensor-Fusion (35%), and Telemetry-Log (25%).',
      'APS is work-conserving: when Safety-IST and Sensor-Fusion are idle, Telemetry-Log can consume spare cycles freely. The moment contention starts, Neutrino enforces exact budget ceilings and preempts over-budget Telemetry-Log threads immediately.',
      'Use SchedCtl(SCHED_APS_QUERY_PARTITION) at startup and runtime to audit actual partition IDs, budget_percent, and critical_budget_cycles.'
    ],
    codeSnippetTitle: 'qnx_target/qnx_irqbench.c — Creating and joining APS partitions',
    codeSnippet: `sched_aps_create_parms create_parms;
APS_INIT_DATA(&create_parms);
create_parms.name = "Safety-IST";
create_parms.budget_percent = 40;
create_parms.critical_budget_ms = 6;
SchedCtl(SCHED_APS_CREATE_PARTITION, &create_parms, sizeof(create_parms));

sched_aps_join_parms join_parms;
APS_INIT_DATA(&join_parms);
join_parms.id = create_parms.id;
join_parms.pid = 0;
join_parms.tid = 0;
SchedCtl(SCHED_APS_JOIN_PARTITION, &join_parms, sizeof(join_parms));`,
    shellCommandTitle: 'Inspect live APS partitions and budgets on a running QNX 8.0 target',
    shellCommand: 'aps show -l && on -X aps=Safety-IST ./qnx_irqbench_aarch64le',
    workbenchPresetId: 'telemetry-runaway-flood',
    workbenchCue: 'Load Runaway flood preset to see APS clamp Telemetry-Log at 25% while FIFO misses hundreds of deadlines.',
    quiz: {
      prompt:
        'When the system is underloaded (idle CPU cycles available), how does QNX APS treat a partition that has already used its 25% nominal budget?',
      options: [
        'APS allows it to consume spare free time (work-conserving), then throttles it immediately if another under-budget partition becomes ready',
        'APS hard-halts the partition until the next 100 ms window boundary even when the CPU is idle',
        'APS permanently kills the process with SIGKILL on the first over-budget tick'
      ],
      correctIndex: 0,
      explanation:
        'Unlike rigid TDMA schedulers, QNX APS is work-conserving: spare cycles are never wasted under nominal load, yet strict budget walls snap shut the instant contention occurs.'
    }
  },
  {
    id: 'critical-time-bankruptcy',
    index: 4,
    title: 'Critical-time borrowing and APS bankruptcy policies',
    durationMin: 9,
    qnxApiFocus: [
      'critical_budget_ms',
      'SCHED_APS_BNKR_BASIC',
      'SCHED_APS_BNKR_CANCEL_BUDGET',
      'SCHED_APS_BNKR_REBOOT'
    ],
    summary:
      'Configure emergency critical-time headroom for bursty safety threads and select the right bankruptcy response when nested DMA surges overrun budgets.',
    objective:
      'Observe the operational trade-off between BASIC, CANCEL_BUDGET, and REBOOT bankruptcy policies during a priority-255 nested DMA surge.',
    technicalDeepDive: [
      'Safety-critical ISTs sometimes encounter transient bursts (such as a 24 kHz encoder surge overlapping nested priority-255 DMA interrupts). Assigning a small critical_budget_ms (e.g., 3–6 ms per 100 ms window) lets the partition borrow CPU time above its nominal share.',
      'If a partition exhausts both its normal budget and its critical_budget_ms within the sliding window, QNX Neutrino declares APS Bankruptcy for that partition and executes the configured SCHED_APS_BNKR_* policy.',
      'SCHED_APS_BNKR_BASIC drops the bankrupt partition back to normal scheduling priority for the rest of the window. SCHED_APS_BNKR_CANCEL_BUDGET zeroes its critical budget completely to shield sibling partitions like Sensor-Fusion.',
      'For ISO 26262 ASIL-D or IEC 62304 Class C fail-safe targets, SCHED_APS_BNKR_REBOOT triggers an immediate deterministic safety-watchdog arrest at the exact bankruptcy microsecond.'
    ],
    codeSnippetTitle: 'qnx_target/qnx_irqbench.c — Configuring APS window & bankruptcy policy',
    codeSnippet: `sched_aps_parms aps_parms;
APS_INIT_DATA(&aps_parms);
uint32_t policy_flags = SCHED_APS_BNKR_CANCEL_BUDGET;
aps_parms.windowsize_ms = 100;
aps_parms.bankruptcy_policyp = &policy_flags;

if (SchedCtl(SCHED_APS_SET_PARMS, &aps_parms, sizeof(aps_parms)) != EOK) {
    perror("SchedCtl(SCHED_APS_SET_PARMS)");
}`,
    shellCommandTitle: 'Query partition bankruptcy flags and critical budget via aps CLI',
    shellCommand: 'aps modify -B cancel_budget && aps show -v -d 1',
    workbenchPresetId: 'nested-dma-bankruptcy',
    workbenchCue: 'Load DMA bankruptcy preset and switch between BASIC, CANCEL_BUDGET, and REBOOT to watch the 100 ms Gantt react.',
    quiz: {
      prompt:
        'What occurs when Safety-IST exhausts its critical_budget_ms under SCHED_APS_BNKR_REBOOT?',
      options: [
        'The kernel triggers a deterministic safety reboot/arrest rather than continuing with degraded real-time guarantees',
        'The kernel silently doubles Safety-IST budget_percent from 40% to 80%',
        'The kernel switches all partitions to round-robin SCHED_RR'
      ],
      correctIndex: 0,
      explanation:
        'SCHED_APS_BNKR_REBOOT enforces a fail-safe policy: exhausting critical time indicates a severe design or hardware fault, arresting execution immediately at the bankruptcy timestamp.'
    }
  },
  {
    id: 'tracelogger-kev-verification',
    index: 5,
    title: 'Kernel trace verification with tracelogger and .kev files',
    durationMin: 6,
    qnxApiFocus: [
      'tracelogger',
      'traceprinter',
      'qirq_kev_header_t',
      'IEEE CRC-32 verification'
    ],
    summary:
      'Capture binary kernel-event traces (.kev) containing INTENTER, IST_WAKE, APS slice accounting, and bankruptcy markers, then verify integrity offline.',
    objective:
      'Export a binary .kev stream from QnxIrqBench, inspect its 28-byte header and 24-byte event records, and verify CRC-32 checksum integrity.',
    technicalDeepDive: [
      'On a live QNX 8.0 target, tracelogger captures nanosecond-stamped microkernel events (_NTO_TRACE_INTENTER, _NTO_TRACE_INTEXIT, thread state transitions, and APS scheduler ticks) into a compact binary .kev file for QNX Momentics System Profiler or traceprinter.',
      'QnxIrqBench implements a bit-exact wire format shared between qnx_target/qnx_irqbench.c and src/engine/kevCodec.ts: a packed 28-byte header (`QKEV` magic, window_ms, cycles_per_sec, record_count, flags), packed 24-byte event records, and a trailing IEEE 802.3 CRC-32 checksum.',
      'You can download the live binary .kev file directly from the top bar of the Workbench or run the deterministic CLI auditor (`npm.cmd run audit:cli`) to validate all four scenarios and verify round-trip binary decoding in CI.'
    ],
    codeSnippetTitle: 'qnx_target/qnx_irqbench.h — Packed binary .kev wire structures',
    codeSnippet: `typedef struct __attribute__((packed)) qirq_kev_header {
    uint32_t magic;          /* 0x56454B51 ('Q','K','E','V') */
    uint16_t version;        /* Format version = 1 */
    uint16_t window_ms;      /* 100 ms APS window */
    uint64_t cycles_per_sec; /* SYSPAGE qtime cycles_per_sec */
    uint32_t record_count;   /* Number of 24-byte records */
    uint32_t irq_vector;     /* Instrumented IRQ vector */
    uint32_t flags;          /* APS active + bankruptcy policy bits */
} qirq_kev_header_t;`,
    shellCommandTitle: 'Capture kernel trace on QNX 8.0 target and inspect with traceprinter',
    shellCommand: 'tracelogger -s 3 -f /tmp/irqbench.kev -c && traceprinter -f /tmp/irqbench.kev | head -n 40',
    workbenchPresetId: 'telemetry-runaway-flood',
    workbenchCue: 'Click Export .kev in the top bar or run npm.cmd run audit:cli to verify binary trace CRC-32 integrity.',
    quiz: {
      prompt:
        'Why does QnxIrqBench append an IEEE 802.3 CRC-32 trailer to exported .kev binary trace files?',
      options: [
        'To detect byte truncation or storage corruption before offline certification parsers consume the trace',
        'To encrypt the trace so traceprinter cannot read timestamps',
        'To compress 64-bit timestamps down to 8-bit offsets'
      ],
      correctIndex: 0,
      explanation:
        'Appending a deterministic CRC-32 checksum over the header and all event records allows offline tooling and CI audits to verify that no trace bytes were corrupted in transit.'
    }
  }
];
