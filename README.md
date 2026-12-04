# QnxIrqBench

**Deterministic QNX Neutrino 8.0 Interrupt Latency, Adaptive Partitioning Scheduler (APS) CPU Budget & Critical-Thread Preemption Workbench + 5-Module Interactive Codelab**

[![Live Workbench](https://img.shields.io/badge/Live%20Workbench-GitHub%20Pages-0F766E)](https://cocvn157.github.io/qnx-irqbench-rtos/)
[![Interactive Codelab](https://img.shields.io/badge/Interactive%20Codelab-5%20Modules-0F766E)](https://cocvn157.github.io/qnx-irqbench-rtos/#codelab)
[![QNX C11 Target](https://img.shields.io/badge/QNX%20SDP%208.0-C11%20Target-334155)](https://cocvn157.github.io/qnx-irqbench-rtos/#target)
[![License: MIT](https://img.shields.io/badge/License-MIT-475569)](./LICENSE)

- **Live Workbench:** https://cocvn157.github.io/qnx-irqbench-rtos/
- **Interactive 5-Module Codelab:** https://cocvn157.github.io/qnx-irqbench-rtos/#codelab
- **QNX 8.0 C11 Target Source Viewer:** https://cocvn157.github.io/qnx-irqbench-rtos/#target
- **HD Demo Video (1280×720 30fps H.264):** https://cdn.jsdelivr.net/gh/cocvn157/qnx-irqbench-rtos@media/qnx-irqbench-demo.mp4

![QnxIrqBench Workbench Screenshot](demo/screenshot.png)

---

## Why QnxIrqBench

Real-time embedded teams migrating to **QNX Neutrino 8.0** routinely hit two hard-to-diagnose failures:

1. **Priority-driven starvation under runaway load:** Under pure `SCHED_FIFO`, a single misconfigured logging or network thread at equal or higher priority starves safety-critical Interrupt Service Threads (ISTs), pushing wake latency past hard `15,000 ns` deadlines.
2. **Unbounded critical-time overruns:** Even with QNX **Adaptive Partitioning Scheduler (APS)** enabled, nested priority-255 DMA bursts can exhaust both nominal partition budgets and `critical_budget_ms`, requiring deterministic verification of `SCHED_APS_BNKR_BASIC`, `SCHED_APS_BNKR_CANCEL_BUDGET`, and `SCHED_APS_BNKR_REBOOT`.

**QnxIrqBench** pairs authentic **QNX SDP 8.0 C11 target code** (`qnx_target/`) with a **deterministic integer-nanosecond microkernel workbench**, **binary `.kev` kernel-trace codec**, **CLI verification harness**, and a **5-module hands-on Codelab** (`#codelab`) runnable right in the browser with zero hardware setup.

---

## Key Capabilities

### 1. Authentic QNX Neutrino 8.0 C11 Target (`qnx_target/`)
- [`qnx_target/qnx_irqbench.h`](qnx_target/qnx_irqbench.h), [`qnx_target/qnx_irqbench.c`](qnx_target/qnx_irqbench.c), and [`qnx_target/Makefile`](qnx_target/Makefile) (`qcc` / `gcc_ntoaarch64le` & `gcc_ntox86_64`).
- Acquires I/O privilege with `ThreadCtl(_NTO_TCTL_IO, 0)`.
- Configures 100 ms APS window, partition budgets (`Safety-IST 40%`, `Sensor-Fusion 35%`, `Telemetry-Log 25%`), and bankruptcy policy via `SchedCtl(SCHED_APS_SET_PARMS / SCHED_APS_CREATE_PARTITION / SCHED_APS_JOIN_PARTITION / SCHED_APS_QUERY_PARTITION)`.
- Attaches event-only interrupts using `InterruptAttachEvent()` supporting both `SIGEV_INTR` (`InterruptWait_r()`) and `SIGEV_PULSE` (`ChannelCreate()` + `MsgReceivePulse()`), re-arming with `InterruptUnmask()`.
- Timestamps IRQ-to-IST wake latency via `ClockCycles()` scaled by `SYSPAGE_ENTRY(qtime)->cycles_per_sec` using 128-bit overflow-safe integer math.
- Exports packed binary `.kev` trace files (`QKEV` 28-byte header + 24-byte kernel event records + IEEE 802.3 CRC-32 trailer).

### 2. Deterministic Integer-Nanosecond Simulation Engine (`src/engine/`)
- **Bit-for-bit deterministic** seeded PRNG and hardware `ClockCycles()` quantization (`1.92 GHz` ARMv8 Generic Timer / `2.40 GHz` x86_64 TSC).
- Exact sorted percentiles (`min`, `p50`, `p95`, `p99`, `p99.9`, `max`, `mean`) matching `qnx_irqbench.c`.
- Exact 100 ms sliding-window CPU accounting (`40 × 2.5 ms` slots conserving `100,000 us` across all partitions, idle time, and `REBOOT` watchdog arrest).
- Side-by-side **APS (`SCHED_APS`) vs Standard `SCHED_FIFO`** comparison across four built-in stress scenarios:

| Scenario | APS p99 | FIFO p99 | APS Missed | FIFO Missed | Window Conserved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nominal 10 kHz motor-encoder IRQ | `4,773 ns` | `4,878 ns` | `0` | `0` | `100,000 us` |
| Telemetry runaway flood (APS vs FIFO) | `5,870 ns` | `121,723 ns` | `0` | `640` | `100,000 us` |
| Nested prio-255 DMA burst & bankruptcy | `50,327 ns` | `149,022 ns` | `353` | `640` | `100,000 us` |
| Cache-cold ISR-to-IST jitter audit | `15,118 ns` | `14,842 ns` | `9` | `7` | `100,000 us` |

### 3. Five-Module Interactive `#codelab`
1. **Event-only ISR dispatch with `InterruptAttachEvent`** (`SIGEV_INTR` vs `SIGEV_PULSE`, `InterruptUnmask`)
2. **Sub-microsecond jitter telemetry with `ClockCycles`** (`SYSPAGE_ENTRY(qtime)->cycles_per_sec`, 128-bit scaling)
3. **Adaptive Partitioning Scheduler (APS) CPU guarantees** (`SchedCtl`, work-conserving free-time sharing, flood isolation)
4. **Critical-time borrowing and APS bankruptcy policies** (`BASIC`, `CANCEL_BUDGET`, `REBOOT`)
5. **Kernel trace verification with `tracelogger` and `.kev` files** (packed wire format & CRC-32 validation)

---

## Local Development, Tests & CLI Audit

```bash
npm install

# Run all 63 deterministic Vitest tests
npx vitest run

# Type-check & production build
npx tsc --noEmit
npm run build

# Run deterministic CLI audit across all 4 scenarios + .kev CRC-32 round-trip
npm run audit:cli

# Start local dev server
npm run dev
```

### Cross-Compiling the QNX 8.0 Target (Requires QNX SDP 8.0)

```bash
cd qnx_target
make aarch64   # Builds qnx_irqbench_aarch64le with qcc -Vgcc_ntoaarch64le
make x86_64    # Builds qnx_irqbench_x86_64 with qcc -Vgcc_ntox86_64
```

---

## Project Layout

```text
qnx-irqbench-rtos/
├── qnx_target/
│   ├── qnx_irqbench.h         # QNX 8.0 C11 target structs, .kev binary header/records, qirq_cycles_to_ns()
│   ├── qnx_irqbench.c         # ThreadCtl, SchedCtl APS, InterruptAttachEvent, ClockCycles, .kev export
│   └── Makefile               # QNX SDP 8.0 qcc aarch64le / x86_64 build rules
├── src/
│   ├── engine/                # Deterministic IRQ/APS simulator, .kev CRC-32 codec, presets, codelab data
│   ├── cli/auditCli.ts        # Deterministic CLI audit runner (`npm run audit:cli`)
│   └── components/            # Workbench charts, APS Gantt, audit table, 5-module Codelab, C11 viewer
├── tests/                     # 63 Vitest tests covering IRQ percentiles, APS conservation, bankruptcy, .kev
└── demo/screenshot.png        # Captured 1280×720 Workbench screenshot
```
