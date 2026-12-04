import { describe, expect, it } from 'vitest';
import { runIrqApsComparison } from '../src/engine/irqApsEngine';
import {
  buildKevRecordsFromResult,
  crc32Ieee,
  decodeKevStream,
  encodeKevStream,
  formatKevEventName,
  KEV_HEADER_BYTES,
  KEV_RECORD_BYTES,
  KEV_TRAILER_BYTES,
  QIRQ_KEV_MAGIC,
  QIRQ_KEV_VERSION
} from '../src/engine/kevCodec';
import { getScenarioPreset, SCENARIO_PRESETS } from '../src/engine/scenarios';
import type { KevEventId } from '../src/engine/types';

describe('Binary .kev kernel trace codec', () => {
  it('matches IEEE 802.3 CRC-32 standard check value 0xCBF43926 for "123456789"', () => {
    const input = new TextEncoder().encode('123456789');
    expect(crc32Ieee(input)).toBe(0xcbf43926);
  });

  it('computes exact wire byte length = 28 + 24 * N + 4', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const { header, records } = buildKevRecordsFromResult(res);
    const bytes = encodeKevStream(header, records);
    expect(bytes.byteLength).toBe(
      KEV_HEADER_BYTES + records.length * KEV_RECORD_BYTES + KEV_TRAILER_BYTES
    );
  });

  it('round-trips header, records, and valid CRC-32 for all 4 scenarios', () => {
    for (const preset of SCENARIO_PRESETS) {
      const res = runIrqApsComparison(preset.config);
      const { header, records } = buildKevRecordsFromResult(res, 33);
      const encoded = encodeKevStream(header, records);
      const decoded = decodeKevStream(encoded);

      expect(decoded.crcValid).toBe(true);
      expect(decoded.header.magic).toBe(QIRQ_KEV_MAGIC);
      expect(decoded.header.version).toBe(QIRQ_KEV_VERSION);
      expect(decoded.header.windowMs).toBe(100);
      expect(decoded.header.cyclesPerSec).toBe(preset.config.cyclesPerSec);
      expect(decoded.header.irqVector).toBe(33);
      expect(decoded.records).toEqual(records);
    }
  });

  it('keeps decoded .kev event timestamps monotonically non-decreasing', () => {
    const res = runIrqApsComparison(getScenarioPreset('telemetry-runaway-flood').config);
    const { header, records } = buildKevRecordsFromResult(res);
    const decoded = decodeKevStream(encodeKevStream(header, records));
    for (let i = 1; i < decoded.records.length; i++) {
      expect(decoded.records[i].timestampNs).toBeGreaterThanOrEqual(
        decoded.records[i - 1].timestampNs
      );
    }
  });

  it('detects single-bit corruption in payload via CRC-32 mismatch', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const { header, records } = buildKevRecordsFromResult(res);
    const bytes = encodeKevStream(header, records);
    bytes[32] ^= 0x01; // Flip 1 bit inside first event record
    const decoded = decodeKevStream(bytes);
    expect(decoded.crcValid).toBe(false);
  });

  it('rejects stream with invalid magic bytes', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const { header, records } = buildKevRecordsFromResult(res);
    const bytes = encodeKevStream(header, records);
    bytes[0] = 0x00;
    expect(() => decodeKevStream(bytes)).toThrow(/Invalid .kev magic/);
  });

  it('rejects truncated stream shorter than header + trailer', () => {
    expect(() => decodeKevStream(new Uint8Array(12))).toThrow(/Invalid .kev stream length/);
  });

  it('rejects stream whose payload byte size disagrees with record_count', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const { header, records } = buildKevRecordsFromResult(res);
    const bytes = encodeKevStream(header, records);
    const truncated = bytes.subarray(0, bytes.byteLength - 8);
    expect(() => decodeKevStream(truncated)).toThrow(/Corrupted .kev payload size/);
  });

  it('encodes distinct policy bits in header.flags for BASIC, CANCEL_BUDGET, REBOOT', () => {
    const base = getScenarioPreset('nested-dma-bankruptcy').config;
    const fBasic = buildKevRecordsFromResult(
      runIrqApsComparison({ ...base, bankruptcyPolicy: 'BASIC' })
    ).header.flags;
    const fCancel = buildKevRecordsFromResult(
      runIrqApsComparison({ ...base, bankruptcyPolicy: 'CANCEL_BUDGET' })
    ).header.flags;
    const fReboot = buildKevRecordsFromResult(
      runIrqApsComparison({ ...base, bankruptcyPolicy: 'REBOOT' })
    ).header.flags;

    expect(fBasic & 1).toBe(1);
    expect((fBasic >> 1) & 3).toBe(0);
    expect((fCancel >> 1) & 3).toBe(1);
    expect((fReboot >> 1) & 3).toBe(2);
  });

  it('emits APS_CRIT_BORROW (0x0031) and APS_BANKRUPTCY (0x0032) records in DMA bankruptcy run', () => {
    const res = runIrqApsComparison(getScenarioPreset('nested-dma-bankruptcy').config);
    const { records } = buildKevRecordsFromResult(res);
    expect(records.some((r) => r.eventId === 0x0031)).toBe(true);
    expect(records.some((r) => r.eventId === 0x0032)).toBe(true);
  });

  it('emits INT_ENTER (0x0010), IST_WAKE (0x0020), and APS_SLICE (0x0030) in nominal run', () => {
    const res = runIrqApsComparison(getScenarioPreset('nominal-encoder-10khz').config);
    const { records } = buildKevRecordsFromResult(res);
    expect(records.some((r) => r.eventId === 0x0010)).toBe(true);
    expect(records.some((r) => r.eventId === 0x0020)).toBe(true);
    expect(records.some((r) => r.eventId === 0x0030)).toBe(true);
    expect(records.some((r) => r.eventId === 0x0032)).toBe(false);
  });

  it('handles zero-record .kev encoding and decoding cleanly', () => {
    const hdr = {
      magic: QIRQ_KEV_MAGIC,
      version: QIRQ_KEV_VERSION,
      windowMs: 100,
      cyclesPerSec: 1_920_000_000,
      recordCount: 0,
      irqVector: 33,
      flags: 1
    };
    const decoded = decodeKevStream(encodeKevStream(hdr, []));
    expect(decoded.crcValid).toBe(true);
    expect(decoded.records).toHaveLength(0);
    expect(decoded.byteLength).toBe(KEV_HEADER_BYTES + KEV_TRAILER_BYTES);
  });

  it('formats all 7 known kernel event IDs plus unknown fallback', () => {
    const ids: KevEventId[] = [0x0010, 0x0011, 0x0020, 0x0021, 0x0030, 0x0031, 0x0032];
    for (const id of ids) {
      expect(formatKevEventName(id)).not.toMatch(/^EVT_/);
    }
    expect(formatKevEventName(0x9999 as KevEventId)).toBe('EVT_0x9999');
  });

  it('produces identical binary bytes on repeated encodes of the same simulation', () => {
    const res = runIrqApsComparison(getScenarioPreset('cache-cold-isr-audit').config);
    const a = buildKevRecordsFromResult(res);
    const b = buildKevRecordsFromResult(res);
    expect(encodeKevStream(a.header, a.records)).toEqual(encodeKevStream(b.header, b.records));
  });
});
