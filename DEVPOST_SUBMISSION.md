# Devpost Submission — QnxIrqBench

- **Project Name:** QnxIrqBench
- **Tagline:** Deterministic QNX Neutrino 8.0 Interrupt Latency, Adaptive Partitioning Scheduler (APS) CPU Budget & Critical-Thread Preemption Workbench + 5-Module Interactive Codelab
- **Target Prize Tracks:** Category 3 — Low-Level Software (`$4,000`), Best Codelab (`$3,500`), Best Use of QNX Technology (`$3,500`)
- **Repository:** https://github.com/cocvn157/qnx-irqbench-rtos
- **Live Demo (Workbench):** https://cocvn157.github.io/qnx-irqbench-rtos/
- **Interactive Codelab (`#codelab`):** https://cocvn157.github.io/qnx-irqbench-rtos/#codelab
- **QNX C11 Target Source (`#target`):** https://cocvn157.github.io/qnx-irqbench-rtos/#target
- **HD Demo Video (1280×720 30fps):** https://cdn.jsdelivr.net/gh/cocvn157/qnx-irqbench-rtos@media/qnx-irqbench-demo.mp4

---

## Inspiration

Debugging real-time interrupt jitter and CPU starvation on safety-critical QNX Neutrino 8.0 targets is notoriously opaque without an oscilloscope, a live QNX board, and Momentics System Profiler. Engineers learning **event-only Interrupt Service Threads (`InterruptAttachEvent`)** and the **QNX Adaptive Partitioning Scheduler (`SchedCtl` / `SCHED_APS_*`)** rarely get to see side-by-side how a runaway high-priority logging thread destroys `SCHED_FIFO` deadlines while QNX APS preserves `Safety-IST` deterministically—or how `SCHED_APS_BNKR_BASIC`, `CANCEL_BUDGET`, and `REBOOT` behave when a priority-255 nested DMA surge exhausts critical time.

We built **QnxIrqBench** as both a real QNX Neutrino 8.0 C11 low-level latency benchmark and an interactive instrumentation bench + 5-module hands-on Codelab that makes QNX microkernel scheduling behavior tangible, reproducible, and verifiable down to the integer nanosecond.

## What It Does

1. **Authentic QNX Neutrino 8.0 C11 Target (`qnx_target/`):**
   - Complete C11 target source (`qnx_irqbench.h`, `qnx_irqbench.c`, `Makefile` for `qcc` `aarch64le` / `x86_64`) demonstrating `ThreadCtl(_NTO_TCTL_IO, 0)`, `InterruptAttachEvent()` (`SIGEV_INTR` + `InterruptWait_r` and `SIGEV_PULSE` + `MsgReceivePulse`), `InterruptUnmask()`, 128-bit safe `ClockCycles()` + `SYSPAGE_ENTRY(qtime)->cycles_per_sec` timing, `SchedCtl(SCHED_APS_SET_PARMS / CREATE_PARTITION / JOIN_PARTITION / QUERY_PARTITION)`, and packed binary `.kev` trace file export with IEEE 802.3 CRC-32 integrity.
2. **Deterministic Integer-Nanosecond Microkernel Workbench (`#workbench`):**
   - Side-by-side **APS (`SCHED_APS`) vs Standard `SCHED_FIFO`** SVG latency histogram (`min`, `p50`, `p95`, `p99`, `p99.9`, `max` in ns) with calibrated oscilloscope cursors and interactive bin probe.
   - Synchronized **100 ms APS Sliding Partition Window Gantt** (`40 × 2.5 ms` slots conserving exact `100,000 us`) across `Safety-IST (40%)`, `Sensor-Fusion (35%)`, and `Telemetry-Log (25%)`, showing critical-time borrowing ticks, telemetry throttling, and exact bankruptcy/watchdog-arrest markers.
   - Four realistic stress presets: **Nominal 10 kHz Motor-Encoder IRQ**, **Telemetry Runaway Flood** (`5,870 ns` APS p99 vs `121,723 ns` FIFO p99 — **20.7× lower p99** and **640 deadline misses avoided**), **Nested Prio-255 DMA Burst & Bankruptcy**, and **Cache-Cold ISR-to-IST Jitter Audit**.
   - Live binary `.kev` download and CLI audit harness (`npm run audit:cli`).
3. **5-Module Hands-On QNX 8.0 Codelab (`#codelab`):**
   - Guided interactive curriculum covering `InterruptAttachEvent`, `ClockCycles()` jitter measurement, `SchedCtl` APS CPU guarantees, critical-time borrowing & bankruptcy policies, and `tracelogger` `.kev` verification—complete with C11 excerpts, copyable `qcc`/`aps`/`tracelogger` target commands, interactive knowledge checks, and direct "Open in Workbench" preset links.

## How We Built It

- **QNX Low-Level Target:** C11 (`<sys/neutrino.h>`, `<sys/sched_aps.h>`, `<sys/syspage.h>`, `<sys/siginfo.h>`, `<sys/trace.h>`) with `qcc` cross-compilation `Makefile`.
- **Simulation & Binary Codec Engine:** Pure TypeScript (`src/engine/`) with seeded `xorshift32` determinism, BigInt `ClockCycles()`-to-nanosecond quantization matching `qirq_cycles_to_ns()`, exact 100 ms slot conservation, and packed little-endian `.kev` encoder/decoder verified with IEEE 802.3 CRC-32 (`0xCBF43926` standard check vector).
- **Precision Instrumentation UI:** React 19 + TypeScript + Vite 6 with bundled `IBM Plex Sans` & `IBM Plex Mono` (`tabular-nums`), custom precision SVG oscilloscope charts, `lucide-react` line icons, and zero bloated runtime chart dependencies.
- **Verification:** `63` Vitest unit/integration tests, strict `tsc --noEmit` (`0` errors), CLI deterministic auditor (`npm run audit:cli`), and automated headless Chrome QA at `1280×720` desktop and `390×844` mobile (`0` console errors, `0` page errors, `0` horizontal overflow).

## Challenges We Ran Into

- Keeping exact microsecond CPU conservation (`100,000 us` across `40` sliding-window slots) simultaneously across work-conserving nominal sharing, flood throttling, critical-time borrowing, and mid-window `SCHED_APS_BNKR_REBOOT` watchdog arrest without floating-point rounding drift.
- Keeping the binary `.kev` header (`28` bytes), event records (`24` bytes), and IEEE 802.3 CRC-32 bit-compatible between the QNX C11 target (`qnx_irqbench.c`) and the TypeScript workbench decoder (`kevCodec.ts`).

## Accomplishments That We're Proud Of

- **20.7× p99 latency protection** (`5,870 ns` APS vs `121,723 ns` FIFO; `0` vs `640` missed deadlines) rendered transparently down to individual histogram bins and 2.5 ms scheduler slices.
- **63/63 passing automated Vitest tests** validating exact sorted percentiles, APS budget conservation, all three bankruptcy policies (`BASIC`, `CANCEL_BUDGET`, `REBOOT`), and bit-exact `.kev` CRC-32 corruption detection.
- Seamless end-to-end pedagogy linking `#codelab` modules -> live `#workbench` stress experiments -> authentic `#target` QNX 8.0 C11 source lines.

## What's Next

- Add live WebSerial / WebSocket streaming ingestion of real hardware `qnx_irqbench_aarch64le` `.kev` captures from Raspberry Pi 4 / QNX 8.0 QEMU targets directly into the browser histogram and APS Gantt.
- Extend the multi-core SMP scheduler view to visualize `ThreadCtl(_NTO_TCTL_RUNMASK)` IRQ core affinity across Cortex-A76 clusters.
