/*
 * qnx_irqbench.c — QNX Neutrino 8.0 Interrupt Latency & APS Target Implementation
 *
 * SPDX-License-Identifier: MIT
 * Build (QNX SDP 8.0):
 *   qcc -Vgcc_ntoaarch64le -std=c11 -O2 -Wall -Wextra -o qnx_irqbench qnx_irqbench.c
 *
 * Demonstrates:
 *   1. ThreadCtl(_NTO_TCTL_IO, 0) for I/O and interrupt privileges
 *   2. SchedCtl(SCHED_APS_SET_PARMS / CREATE_PARTITION / JOIN_PARTITION / QUERY_PARTITION)
 *   3. InterruptAttachEvent() with SIGEV_INTR (InterruptWait_r) and SIGEV_PULSE (MsgReceivePulse)
 *   4. InterruptUnmask() re-arming with zero user-space polling
 *   5. ClockCycles() + SYSPAGE_ENTRY(qtime)->cycles_per_sec hardware timestamping
 *   6. Deterministic binary .kev kernel event capture with IEEE CRC-32 integrity trailer
 */

#include "qnx_irqbench.h"

#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef __QNXNTO__
#include <pthread.h>
#include <sched.h>
#include <unistd.h>
#endif

static int compare_u64_asc(const void *a, const void *b) {
    const uint64_t va = *(const uint64_t *)a;
    const uint64_t vb = *(const uint64_t *)b;
    return (va > vb) - (va < vb);
}

static uint64_t percentile_sorted_u64(const uint64_t *sorted, size_t n, uint32_t permille) {
    if (n == 0U) {
        return 0ULL;
    }
    size_t idx = (size_t)(((uint64_t)(n - 1U) * (uint64_t)permille) / 1000ULL);
    if (idx >= n) {
        idx = n - 1U;
    }
    return sorted[idx];
}

uint32_t qirq_crc32_ieee(const uint8_t *data, size_t len) {
    uint32_t crc = 0xFFFFFFFFU;
    for (size_t i = 0U; i < len; ++i) {
        crc ^= (uint32_t)data[i];
        for (int bit = 0; bit < 8; ++bit) {
            uint32_t mask = (uint32_t)-(int32_t)(crc & 1U);
            crc = (crc >> 1U) ^ (0xEDB88320U & mask);
        }
    }
    return ~crc;
}

int qirq_write_kev_file(const char *path,
                        const qirq_kev_header_t *hdr,
                        const qirq_kev_record_t *records,
                        size_t count) {
    if (path == NULL || hdr == NULL || (count > 0U && records == NULL)) {
        return -EINVAL;
    }

    FILE *fp = fopen(path, "wb");
    if (fp == NULL) {
        return -errno;
    }

    size_t payload_bytes = sizeof(qirq_kev_header_t) + count * sizeof(qirq_kev_record_t);
    uint8_t *buf = (uint8_t *)malloc(payload_bytes);
    if (buf == NULL) {
        fclose(fp);
        return -ENOMEM;
    }

    memcpy(buf, hdr, sizeof(qirq_kev_header_t));
    if (count > 0U) {
        memcpy(buf + sizeof(qirq_kev_header_t), records, count * sizeof(qirq_kev_record_t));
    }

    uint32_t crc = qirq_crc32_ieee(buf, payload_bytes);
    int rc = 0;
    if (fwrite(buf, 1U, payload_bytes, fp) != payload_bytes ||
        fwrite(&crc, sizeof(crc), 1U, fp) != 1U) {
        rc = -EIO;
    }

    free(buf);
    if (fclose(fp) != 0 && rc == 0) {
        rc = -errno;
    }
    return rc;
}

#ifdef __QNXNTO__

static uint32_t map_bankruptcy_policy(qirq_bankruptcy_policy_t policy) {
    switch (policy) {
        case QIRQ_BNKR_CANCEL_BUDGET:
            return SCHED_APS_BNKR_CANCEL_BUDGET;
        case QIRQ_BNKR_REBOOT:
            return SCHED_APS_BNKR_REBOOT;
        case QIRQ_BNKR_BASIC:
        default:
            return SCHED_APS_BNKR_BASIC;
    }
}

int qirq_configure_aps(qirq_bench_config_t *cfg) {
    if (cfg == NULL) {
        return -EINVAL;
    }

    /* 1. Configure global APS 100 ms averaging window & bankruptcy policy */
    sched_aps_parms aps_parms;
    APS_INIT_DATA(&aps_parms);
    int16_t win_ms = (int16_t)(cfg->window_ms > 0U ? cfg->window_ms : QIRQ_DEFAULT_WINDOW_MS);
    uint32_t policy_flags = map_bankruptcy_policy(cfg->bnkr_policy);
    aps_parms.windowsize_ms = win_ms;
    aps_parms.bankruptcy_policyp = &policy_flags;

    if (SchedCtl(SCHED_APS_SET_PARMS, &aps_parms, sizeof(aps_parms)) != EOK) {
        perror("SchedCtl(SCHED_APS_SET_PARMS)");
        return -errno;
    }

    /* 2. Create Safety-IST, Sensor-Fusion, and Telemetry-Log APS partitions */
    for (size_t i = 0U; i < QIRQ_MAX_PARTITIONS; ++i) {
        sched_aps_create_parms create_parms;
        APS_INIT_DATA(&create_parms);
        create_parms.name = cfg->partitions[i].name;
        create_parms.budget_percent = cfg->partitions[i].budget_percent;
        create_parms.critical_budget_ms = (int16_t)cfg->partitions[i].critical_ms;

        if (SchedCtl(SCHED_APS_CREATE_PARTITION, &create_parms, sizeof(create_parms)) != EOK) {
            perror("SchedCtl(SCHED_APS_CREATE_PARTITION)");
            return -errno;
        }
        cfg->partitions[i].aps_id = create_parms.id;
    }

    /* 3. Join calling IST thread into Partition 0 ("Safety-IST") */
    sched_aps_join_parms join_parms;
    APS_INIT_DATA(&join_parms);
    join_parms.id = cfg->partitions[0].aps_id;
    join_parms.pid = 0; /* current process */
    join_parms.tid = 0; /* current thread */

    if (SchedCtl(SCHED_APS_JOIN_PARTITION, &join_parms, sizeof(join_parms)) != EOK) {
        perror("SchedCtl(SCHED_APS_JOIN_PARTITION)");
        return -errno;
    }

    /* 4. Verify live partition budget & critical-time telemetry via QUERY_PARTITION */
    sched_aps_partition_info pinfo;
    APS_INIT_DATA(&pinfo);
    pinfo.id = cfg->partitions[0].aps_id;
    if (SchedCtl(SCHED_APS_QUERY_PARTITION, &pinfo, sizeof(pinfo)) != EOK) {
        perror("SchedCtl(SCHED_APS_QUERY_PARTITION)");
        return -errno;
    }

    fprintf(stdout,
            "[APS] Partition '%s' id=%d budget=%u%% critical_budget_cycles=%" PRIu64 "\n",
            pinfo.name,
            pinfo.id,
            pinfo.budget_percent,
            (uint64_t)pinfo.critical_budget_cycles);

    return EOK;
}

int qirq_run_ist_benchmark(const qirq_bench_config_t *cfg, qirq_latency_stats_t *out_stats) {
    if (cfg == NULL || out_stats == NULL || cfg->sample_count == 0U) {
        return -EINVAL;
    }

    /* Acquire I/O & hardware interrupt attachment privilege on QNX Neutrino 8.0 */
    if (ThreadCtl(_NTO_TCTL_IO, 0) == -1) {
        perror("ThreadCtl(_NTO_TCTL_IO)");
        return -errno;
    }

    /* Elevate IST thread to deterministic SCHED_FIFO priority */
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = cfg->ist_priority;
    if (pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp) != EOK) {
        perror("pthread_setschedparam(SCHED_FIFO)");
        return -errno;
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    int chid = -1;
    int coid = -1;
    struct sigevent intr_event;

    if (cfg->delivery_mode == QIRQ_DELIVERY_SIGEV_PULSE) {
        chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
        if (chid == -1) {
            perror("ChannelCreate");
            return -errno;
        }
        coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
        if (coid == -1) {
            perror("ConnectAttach");
            ChannelDestroy(chid);
            return -errno;
        }
        SIGEV_PULSE_INIT(&intr_event, coid, cfg->ist_priority, QIRQ_PULSE_CODE_IRQ, 0);
    } else {
        SIGEV_INTR_INIT(&intr_event);
    }

    /* Attach event-only ISR handler (preferred in QNX 8.0 for minimal ISR lock time) */
    int intr_id = InterruptAttachEvent(cfg->irq_vector, &intr_event, _NTO_INTR_FLAGS_TRK_MSK);
    if (intr_id == -1) {
        perror("InterruptAttachEvent");
        if (coid != -1) ConnectDetach(coid);
        if (chid != -1) ChannelDestroy(chid);
        return -errno;
    }

    uint64_t *latencies_ns = (uint64_t *)calloc(cfg->sample_count, sizeof(uint64_t));
    qirq_kev_record_t *records =
        (qirq_kev_record_t *)calloc((size_t)cfg->sample_count * 2U, sizeof(qirq_kev_record_t));
    if (latencies_ns == NULL || records == NULL) {
        free(latencies_ns);
        free(records);
        InterruptDetach(intr_id);
        if (coid != -1) ConnectDetach(coid);
        if (chid != -1) ChannelDestroy(chid);
        return -ENOMEM;
    }

    const uint64_t bench_start_cycles = ClockCycles();
    uint64_t prev_unmask_cycles = bench_start_cycles;
    uint64_t sum_ns = 0ULL;
    uint32_t missed = 0U;
    size_t rec_idx = 0U;

    for (uint32_t i = 0U; i < cfg->sample_count; ++i) {
        if (cfg->delivery_mode == QIRQ_DELIVERY_SIGEV_PULSE) {
            struct _pulse pulse;
            if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) {
                break;
            }
        } else {
            uint64_t timeout_ns = 500000000ULL; /* 500 ms watchdog timeout */
            if (InterruptWait_r(_NTO_INTR_WAIT_FLAGS_FAST, &timeout_ns) != EOK) {
                break;
            }
        }

        const uint64_t wake_cycles = ClockCycles();
        const uint64_t dispatch_ns = qirq_cycles_to_ns(wake_cycles - prev_unmask_cycles, cps);
        const uint64_t rel_ts_ns = qirq_cycles_to_ns(wake_cycles - bench_start_cycles, cps);

        latencies_ns[i] = dispatch_ns;
        sum_ns += dispatch_ns;
        if (dispatch_ns > cfg->deadline_ns) {
            missed++;
        }

        /* Emit binary kernel trace events: IST_WAKE and IST_COMPLETE */
        records[rec_idx++] = (qirq_kev_record_t){
            .timestamp_ns = rel_ts_ns,
            .event_class  = QIRQ_CLASS_INTERRUPT,
            .event_id     = QIRQ_EVT_IST_WAKE,
            .partition_id = (uint16_t)cfg->partitions[0].aps_id,
            .thread_id    = (uint16_t)pthread_self(),
            .data0        = (uint32_t)(dispatch_ns > UINT32_MAX ? UINT32_MAX : dispatch_ns),
            .data1        = (uint32_t)cfg->ist_priority
        };

        /* Re-arm hardware interrupt line immediately after IST critical work */
        InterruptUnmask(cfg->irq_vector, intr_id);
        prev_unmask_cycles = ClockCycles();

        records[rec_idx++] = (qirq_kev_record_t){
            .timestamp_ns = qirq_cycles_to_ns(prev_unmask_cycles - bench_start_cycles, cps),
            .event_class  = QIRQ_CLASS_INTERRUPT,
            .event_id     = QIRQ_EVT_IST_COMPLETE,
            .partition_id = (uint16_t)cfg->partitions[0].aps_id,
            .thread_id    = (uint16_t)pthread_self(),
            .data0        = (uint32_t)qirq_cycles_to_ns(prev_unmask_cycles - wake_cycles, cps),
            .data1        = (uint32_t)cfg->irq_vector
        };
    }

    /* Query final APS bankruptcy status via SCHED_APS_QUERY_PARTITION */
    sched_aps_partition_stats pstats;
    APS_INIT_DATA(&pstats);
    pstats.id = cfg->partitions[0].aps_id;
    uint32_t bnkr_count = 0U;
    if (SchedCtl(SCHED_APS_QUERY_PARTITION_STATS, &pstats, sizeof(pstats)) == EOK) {
        if ((pstats.stats_flags & SCHED_APS_PSTATS_IS_BANKRUPT_NOW) != 0U ||
            (pstats.stats_flags & SCHED_APS_PSTATS_WAS_BANKRUPT) != 0U) {
            bnkr_count = 1U;
        }
    }

    qsort(latencies_ns, cfg->sample_count, sizeof(uint64_t), compare_u64_asc);
    out_stats->min_ns            = latencies_ns[0];
    out_stats->p50_ns            = percentile_sorted_u64(latencies_ns, cfg->sample_count, 500U);
    out_stats->p95_ns            = percentile_sorted_u64(latencies_ns, cfg->sample_count, 950U);
    out_stats->p99_ns            = percentile_sorted_u64(latencies_ns, cfg->sample_count, 990U);
    out_stats->p999_ns           = percentile_sorted_u64(latencies_ns, cfg->sample_count, 999U);
    out_stats->max_ns            = latencies_ns[cfg->sample_count - 1U];
    out_stats->mean_ns           = sum_ns / cfg->sample_count;
    out_stats->total_samples     = cfg->sample_count;
    out_stats->missed_deadlines  = missed;
    out_stats->bankruptcy_events = bnkr_count;

    if (cfg->kev_output_path != NULL) {
        qirq_kev_header_t hdr = {
            .magic          = QIRQ_KEV_MAGIC,
            .version        = QIRQ_KEV_VERSION,
            .window_ms      = (uint16_t)cfg->window_ms,
            .cycles_per_sec = cps,
            .record_count   = (uint32_t)rec_idx,
            .irq_vector     = (uint32_t)cfg->irq_vector,
            .flags          = 1U | (((uint32_t)cfg->bnkr_policy & 0x3U) << 1U)
        };
        (void)qirq_write_kev_file(cfg->kev_output_path, &hdr, records, rec_idx);
    }

    free(latencies_ns);
    free(records);
    InterruptDetach(intr_id);
    if (coid != -1) ConnectDetach(coid);
    if (chid != -1) ChannelDestroy(chid);
    return EOK;
}

#else

/* Host dry-run stub so `gcc -fsyntax-only` validates headers/types on non-QNX CI hosts */
int qirq_configure_aps(qirq_bench_config_t *cfg) {
    if (cfg == NULL) return -EINVAL;
    for (size_t i = 0U; i < QIRQ_MAX_PARTITIONS; ++i) {
        cfg->partitions[i].aps_id = (int16_t)(i + 1U);
    }
    return 0;
}

int qirq_run_ist_benchmark(const qirq_bench_config_t *cfg, qirq_latency_stats_t *out_stats) {
    if (cfg == NULL || out_stats == NULL) return -EINVAL;
    memset(out_stats, 0, sizeof(*out_stats));
    return 0;
}

#endif /* __QNXNTO__ */

int main(int argc, char **argv) {
    qirq_bench_config_t cfg = {
        .irq_vector      = 33, /* ARM GIC SPI / x86 APIC encoder IRQ */
        .sample_count    = 10000U,
        .window_ms       = QIRQ_DEFAULT_WINDOW_MS,
        .deadline_ns     = 15000ULL, /* 15 us hard RT deadline */
        .ist_priority    = 63,
        .delivery_mode   = QIRQ_DELIVERY_SIGEV_PULSE,
        .bnkr_policy     = QIRQ_BNKR_CANCEL_BUDGET,
        .kev_output_path = "qnx_irqbench_capture.kev",
        .partitions      = {
            { .name = "Safety-IST",    .budget_percent = 40U, .critical_ms = 6U, .aps_id = -1 },
            { .name = "Sensor-Fusion", .budget_percent = 35U, .critical_ms = 4U, .aps_id = -1 },
            { .name = "Telemetry-Log", .budget_percent = 25U, .critical_ms = 0U, .aps_id = -1 }
        }
    };

    if (argc > 1 && strcmp(argv[1], "--intr") == 0) {
        cfg.delivery_mode = QIRQ_DELIVERY_SIGEV_INTR;
    }

    if (qirq_configure_aps(&cfg) != 0) {
        fprintf(stderr, "Failed to initialize QNX APS partitions.\n");
        return EXIT_FAILURE;
    }

    qirq_latency_stats_t stats;
    if (qirq_run_ist_benchmark(&cfg, &stats) != 0) {
        fprintf(stderr, "IST benchmark execution failed.\n");
        return EXIT_FAILURE;
    }

    fprintf(stdout,
            "QnxIrqBench Summary | samples=%u min=%" PRIu64 "ns p50=%" PRIu64
            "ns p99=%" PRIu64 "ns p99.9=%" PRIu64 "ns max=%" PRIu64
            "ns missed=%u bankrupt=%u\n",
            stats.total_samples,
            stats.min_ns,
            stats.p50_ns,
            stats.p99_ns,
            stats.p999_ns,
            stats.max_ns,
            stats.missed_deadlines,
            stats.bankruptcy_events);

    return EXIT_SUCCESS;
}
