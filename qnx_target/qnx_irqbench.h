/*
 * qnx_irqbench.h — QNX Neutrino 8.0 Interrupt Latency & APS Workbench Target Header
 *
 * SPDX-License-Identifier: MIT
 * Target: QNX SDP 8.0 (aarch64le / x86_64) — C11
 *
 * Defines Adaptive Partitioning Scheduler (APS) partition descriptors,
 * InterruptAttachEvent (SIGEV_INTR / SIGEV_PULSE) telemetry records,
 * ClockCycles() nanosecond histogram structures, and binary .kev trace frames.
 */

#ifndef QNX_IRQBENCH_H
#define QNX_IRQBENCH_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __QNXNTO__
#include <sys/neutrino.h>
#include <sys/sched_aps.h>
#include <sys/siginfo.h>
#include <sys/syspage.h>
#include <sys/trace.h>
#endif

/* Binary .kev trace wire constants (shared with TypeScript decoder) */
#define QIRQ_KEV_MAGIC            0x56454B51U /* 'Q','K','E','V' little-endian */
#define QIRQ_KEV_VERSION          1U
#define QIRQ_MAX_PARTITIONS       3U
#define QIRQ_DEFAULT_WINDOW_MS    100U
#define QIRQ_PULSE_CODE_IRQ       (_PULSE_CODE_MINAVAIL + 1)
#define QIRQ_PULSE_CODE_BNKR      (_PULSE_CODE_MINAVAIL + 2)

/* QNX kernel trace event classes modeled in QnxIrqBench */
typedef enum qirq_event_class {
    QIRQ_CLASS_CONTROL    = 0x01U,
    QIRQ_CLASS_INTERRUPT  = 0x02U,
    QIRQ_CLASS_THREAD     = 0x03U,
    QIRQ_CLASS_APS        = 0x04U
} qirq_event_class_t;

typedef enum qirq_event_id {
    QIRQ_EVT_INT_ENTER        = 0x0010U, /* _NTO_TRACE_INTENTER */
    QIRQ_EVT_INT_EXIT         = 0x0011U, /* _NTO_TRACE_INTEXIT  */
    QIRQ_EVT_IST_WAKE         = 0x0020U, /* SIGEV_PULSE / SIGEV_INTR dispatch */
    QIRQ_EVT_IST_COMPLETE     = 0x0021U, /* InterruptUnmask() completed */
    QIRQ_EVT_APS_SLICE        = 0x0030U, /* Partition window slice accounted */
    QIRQ_EVT_APS_CRIT_BORROW  = 0x0031U, /* Critical-time budget consumed */
    QIRQ_EVT_APS_BANKRUPTCY   = 0x0032U  /* SCHED_APS_BNKR_* policy triggered */
} qirq_event_id_t;

typedef enum qirq_delivery_mode {
    QIRQ_DELIVERY_SIGEV_INTR  = 0, /* InterruptWait_r() tight IST loop */
    QIRQ_DELIVERY_SIGEV_PULSE = 1  /* ChannelCreate() + MsgReceivePulse() IST */
} qirq_delivery_mode_t;

typedef enum qirq_bankruptcy_policy {
    QIRQ_BNKR_BASIC         = 0, /* SCHED_APS_BNKR_BASIC: drop to normal priority */
    QIRQ_BNKR_CANCEL_BUDGET = 1, /* SCHED_APS_BNKR_CANCEL_BUDGET: zero critical budget */
    QIRQ_BNKR_REBOOT        = 2  /* SCHED_APS_BNKR_REBOOT: safety watchdog reset */
} qirq_bankruptcy_policy_t;

typedef struct qirq_partition_spec {
    char     name[16];          /* APS partition name (e.g. "Safety-IST") */
    uint16_t budget_percent;    /* Normal CPU budget percentage (sum <= 100) */
    uint16_t critical_ms;       /* Critical-time budget in ms per window */
    int16_t  aps_id;            /* Returned by SCHED_APS_CREATE_PARTITION */
    uint16_t reserved;
} qirq_partition_spec_t;

typedef struct qirq_bench_config {
    int                      irq_vector;       /* Hardware IRQ vector number */
    uint32_t                 sample_count;     /* Target IRQ samples to capture */
    uint32_t                 window_ms;        /* APS sliding window (default 100 ms) */
    uint32_t                 deadline_ns;      /* Real-time IST dispatch deadline */
    int                      ist_priority;     /* Real-time FIFO priority (e.g. 63) */
    qirq_delivery_mode_t     delivery_mode;    /* SIGEV_INTR vs SIGEV_PULSE */
    qirq_bankruptcy_policy_t bnkr_policy;      /* APS critical-overrun policy */
    const char              *kev_output_path;  /* Output binary .kev trace file */
    qirq_partition_spec_t    partitions[QIRQ_MAX_PARTITIONS];
} qirq_bench_config_t;

typedef struct qirq_latency_stats {
    uint64_t min_ns;
    uint64_t p50_ns;
    uint64_t p95_ns;
    uint64_t p99_ns;
    uint64_t p999_ns;
    uint64_t max_ns;
    uint64_t mean_ns;
    uint32_t total_samples;
    uint32_t missed_deadlines;
    uint32_t bankruptcy_events;
} qirq_latency_stats_t;

/* Packed 28-byte binary .kev file header (little-endian) */
typedef struct __attribute__((packed)) qirq_kev_header {
    uint32_t magic;             /* QIRQ_KEV_MAGIC */
    uint16_t version;           /* QIRQ_KEV_VERSION */
    uint16_t window_ms;         /* APS averaging window in ms */
    uint64_t cycles_per_sec;    /* SYSPAGE_ENTRY(qtime)->cycles_per_sec */
    uint32_t record_count;      /* Number of qirq_kev_record_t entries */
    uint32_t irq_vector;        /* Instrumented hardware IRQ vector */
    uint32_t flags;             /* Bit 0: APS enabled, Bits 1-2: bankruptcy policy */
} qirq_kev_header_t;

/* Packed 24-byte binary .kev event record (little-endian) */
typedef struct __attribute__((packed)) qirq_kev_record {
    uint64_t timestamp_ns;      /* Monotonic nanosecond offset from ClockCycles() */
    uint16_t event_class;       /* qirq_event_class_t */
    uint16_t event_id;          /* qirq_event_id_t */
    uint16_t partition_id;      /* APS partition ID (0..2) */
    uint16_t thread_id;         /* Neutrino tid */
    uint32_t data0;             /* Latency ns or slice us */
    uint32_t data1;             /* Priority or bankruptcy flags */
} qirq_kev_record_t;

/* Helper inline conversion: ClockCycles delta -> integer nanoseconds */
static inline uint64_t qirq_cycles_to_ns(uint64_t delta_cycles, uint64_t cycles_per_sec) {
    if (cycles_per_sec == 0ULL) {
        return 0ULL;
    }
#if defined(__SIZEOF_INT128__)
    return (uint64_t)(((__uint128_t)delta_cycles * 1000000000ULL) / cycles_per_sec);
#else
    uint64_t sec = delta_cycles / cycles_per_sec;
    uint64_t rem = delta_cycles % cycles_per_sec;
    return sec * 1000000000ULL + (rem * 1000000000ULL) / cycles_per_sec;
#endif
}

int qirq_configure_aps(qirq_bench_config_t *cfg);
int qirq_run_ist_benchmark(const qirq_bench_config_t *cfg, qirq_latency_stats_t *out_stats);
int qirq_write_kev_file(const char *path,
                        const qirq_kev_header_t *hdr,
                        const qirq_kev_record_t *records,
                        size_t count);
uint32_t qirq_crc32_ieee(const uint8_t *data, size_t len);

#endif /* QNX_IRQBENCH_H */
