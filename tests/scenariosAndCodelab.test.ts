import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODELAB_MODULES } from '../src/engine/codelabData';
import { getScenarioPreset, SCENARIO_PRESETS } from '../src/engine/scenarios';
import type { ScenarioId } from '../src/engine/types';

describe('Stress scenario catalog invariants', () => {
  it('defines all 4 required stress scenarios with unique IDs and distinct seeds', () => {
    expect(SCENARIO_PRESETS).toHaveLength(4);
    const ids = new Set(SCENARIO_PRESETS.map((s) => s.id));
    const seeds = new Set(SCENARIO_PRESETS.map((s) => s.config.seed));
    expect(ids.size).toBe(4);
    expect(seeds.size).toBe(4);
  });

  it('falls back safely when getScenarioPreset receives an unknown ID', () => {
    const fallback = getScenarioPreset('non-existent' as ScenarioId);
    expect(fallback.id).toBe(SCENARIO_PRESETS[0].id);
  });

  it('keeps configured Safety + Sensor budgets strictly below 100% so Telemetry-Log has budget', () => {
    for (const preset of SCENARIO_PRESETS) {
      const sum = preset.config.safetyBudgetPct + preset.config.sensorBudgetPct;
      expect(sum).toBeGreaterThanOrEqual(50);
      expect(sum).toBeLessThanOrEqual(90);
    }
  });
});

describe('Interactive 5-module QNX 8.0 Codelab catalog', () => {
  it('provides exactly 5 ordered modules numbered 1 through 5', () => {
    expect(CODELAB_MODULES).toHaveLength(5);
    expect(CODELAB_MODULES.map((m) => m.index)).toEqual([1, 2, 3, 4, 5]);
  });

  it('gives every module unique ID, non-empty deep dive, C11 snippet, and copyable shell command', () => {
    const ids = new Set<string>();
    for (const mod of CODELAB_MODULES) {
      ids.add(mod.id);
      expect(mod.title.length).toBeGreaterThan(10);
      expect(mod.qnxApiFocus.length).toBeGreaterThanOrEqual(3);
      expect(mod.technicalDeepDive.length).toBeGreaterThanOrEqual(3);
      expect(mod.codeSnippet.length).toBeGreaterThan(40);
      expect(mod.shellCommand.length).toBeGreaterThan(10);
    }
    expect(ids.size).toBe(5);
  });

  it('links every Codelab module to a valid Workbench scenario preset', () => {
    const validIds = new Set(SCENARIO_PRESETS.map((s) => s.id));
    for (const mod of CODELAB_MODULES) {
      expect(validIds.has(mod.workbenchPresetId)).toBe(true);
    }
  });

  it('validates interactive quiz structure and correct answer bounds for all 5 modules', () => {
    for (const mod of CODELAB_MODULES) {
      expect(mod.quiz.prompt.length).toBeGreaterThan(15);
      expect(mod.quiz.options.length).toBe(3);
      expect(mod.quiz.correctIndex).toBeGreaterThanOrEqual(0);
      expect(mod.quiz.correctIndex).toBeLessThan(mod.quiz.options.length);
      expect(mod.quiz.explanation.length).toBeGreaterThan(20);
    }
  });

  it('covers InterruptAttachEvent, ClockCycles, SchedCtl APS, Bankruptcy, and tracelogger across modules', () => {
    const combined = CODELAB_MODULES.map((m) =>
      [m.title, m.summary, m.codeSnippet, m.shellCommand, ...m.qnxApiFocus].join(' ')
    ).join('\n');
    expect(combined).toContain('InterruptAttachEvent');
    expect(combined).toContain('ClockCycles');
    expect(combined).toContain('SCHED_APS_CREATE_PARTITION');
    expect(combined).toContain('SCHED_APS_BNKR_REBOOT');
    expect(combined).toContain('tracelogger');
  });
});

describe('Authentic QNX Neutrino 8.0 C11 target sources', () => {
  const root = resolve(process.cwd(), 'qnx_target');
  const hSrc = readFileSync(resolve(root, 'qnx_irqbench.h'), 'utf8');
  const cSrc = readFileSync(resolve(root, 'qnx_irqbench.c'), 'utf8');
  const mkSrc = readFileSync(resolve(root, 'Makefile'), 'utf8');

  it('includes QNX Neutrino 8.0 headers and packed .kev binary structures in qnx_irqbench.h', () => {
    expect(hSrc).toContain('#include <sys/neutrino.h>');
    expect(hSrc).toContain('#include <sys/sched_aps.h>');
    expect(hSrc).toContain('#include <sys/syspage.h>');
    expect(hSrc).toContain('qirq_kev_header');
    expect(hSrc).toContain('qirq_kev_record');
    expect(hSrc).toContain('qirq_cycles_to_ns');
  });

  it('implements ThreadCtl(_NTO_TCTL_IO, 0), InterruptAttachEvent, SIGEV_INTR/PULSE, and InterruptUnmask', () => {
    expect(cSrc).toContain('ThreadCtl(_NTO_TCTL_IO, 0)');
    expect(cSrc).toContain('InterruptAttachEvent(');
    expect(cSrc).toContain('SIGEV_INTR_INIT(');
    expect(cSrc).toContain('SIGEV_PULSE_INIT(');
    expect(cSrc).toContain('InterruptWait_r(');
    expect(cSrc).toContain('MsgReceivePulse(');
    expect(cSrc).toContain('InterruptUnmask(');
  });

  it('implements ClockCycles() + SYSPAGE_ENTRY(qtime)->cycles_per_sec hardware timestamping', () => {
    expect(cSrc).toContain('ClockCycles()');
    expect(cSrc).toContain('SYSPAGE_ENTRY(qtime)->cycles_per_sec');
  });

  it('implements SchedCtl APS create, join, query, set parms, and bankruptcy policies', () => {
    expect(cSrc).toContain('SCHED_APS_SET_PARMS');
    expect(cSrc).toContain('SCHED_APS_CREATE_PARTITION');
    expect(cSrc).toContain('SCHED_APS_JOIN_PARTITION');
    expect(cSrc).toContain('SCHED_APS_QUERY_PARTITION');
    expect(cSrc).toContain('SCHED_APS_BNKR_BASIC');
    expect(cSrc).toContain('SCHED_APS_BNKR_CANCEL_BUDGET');
    expect(cSrc).toContain('SCHED_APS_BNKR_REBOOT');
  });

  it('implements IEEE CRC-32 .kev export matching TypeScript decoder polynomial', () => {
    expect(cSrc).toContain('0xEDB88320U');
    expect(cSrc).toContain('qirq_write_kev_file');
  });

  it('provides qcc cross-compilation targets for aarch64le and x86_64 in Makefile', () => {
    expect(mkSrc).toContain('qcc');
    expect(mkSrc).toContain('gcc_ntoaarch64le');
    expect(mkSrc).toContain('gcc_ntox86_64');
  });
});
