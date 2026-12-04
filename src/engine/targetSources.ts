import headerSource from '../../qnx_target/qnx_irqbench.h?raw';
import implSource from '../../qnx_target/qnx_irqbench.c?raw';
import makefileSource from '../../qnx_target/Makefile?raw';

export interface TargetSourceFile {
  id: 'c' | 'h' | 'makefile';
  filename: string;
  path: string;
  language: string;
  description: string;
  content: string;
  apiAnchors: { label: string; search: string }[];
}

export const TARGET_SOURCE_FILES: TargetSourceFile[] = [
  {
    id: 'c',
    filename: 'qnx_irqbench.c',
    path: 'qnx_target/qnx_irqbench.c',
    language: 'C11 (QNX SDP 8.0)',
    description:
      'Full Neutrino 8.0 IST benchmark: ThreadCtl(_NTO_TCTL_IO), SchedCtl APS partition setup, InterruptAttachEvent(SIGEV_INTR / SIGEV_PULSE), InterruptUnmask(), ClockCycles(), and .kev binary writer.',
    content: implSource,
    apiAnchors: [
      { label: 'SchedCtl(SCHED_APS_*)', search: 'qirq_configure_aps(' },
      { label: 'ThreadCtl(_NTO_TCTL_IO)', search: 'ThreadCtl(_NTO_TCTL_IO' },
      { label: 'InterruptAttachEvent', search: 'InterruptAttachEvent(' },
      { label: 'ClockCycles() + qtime', search: 'SYSPAGE_ENTRY(qtime)' },
      { label: 'InterruptUnmask()', search: 'InterruptUnmask(' },
      { label: 'qirq_write_kev_file()', search: 'qirq_write_kev_file(' }
    ]
  },
  {
    id: 'h',
    filename: 'qnx_irqbench.h',
    path: 'qnx_target/qnx_irqbench.h',
    language: 'C11 Header',
    description:
      'Packed .kev binary header/record layouts, APS bankruptcy policy enums, partition specs, and 128-bit overflow-safe qirq_cycles_to_ns() converter.',
    content: headerSource,
    apiAnchors: [
      { label: 'qirq_event_id_t', search: 'typedef enum qirq_event_id' },
      { label: 'qirq_bankruptcy_policy_t', search: 'typedef enum qirq_bankruptcy_policy' },
      { label: 'qirq_kev_header_t', search: 'qirq_kev_header' },
      { label: 'qirq_cycles_to_ns()', search: 'qirq_cycles_to_ns(' }
    ]
  },
  {
    id: 'makefile',
    filename: 'Makefile',
    path: 'qnx_target/Makefile',
    language: 'GNU Make (qcc)',
    description:
      'QNX SDP 8.0 cross-compilation targets for aarch64le and x86_64 via qcc plus host C11 syntax verification.',
    content: makefileSource,
    apiAnchors: [
      { label: 'aarch64le target', search: 'aarch64:' },
      { label: 'x86_64 target', search: 'x86_64:' },
      { label: 'host-check target', search: 'host-check:' }
    ]
  }
];
