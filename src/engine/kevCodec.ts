import type {
  BankruptcyPolicy,
  ComparisonResult,
  KevDecodedStream,
  KevEventClass,
  KevEventId,
  KevHeader,
  KevRecord
} from './types';

export const QIRQ_KEV_MAGIC = 0x56454b51; // 'Q','K','E','V' little-endian
export const QIRQ_KEV_VERSION = 1;
export const KEV_HEADER_BYTES = 28;
export const KEV_RECORD_BYTES = 24;
export const KEV_TRAILER_BYTES = 4;

/**
 * IEEE 802.3 CRC-32 matching qirq_crc32_ieee() in qnx_target/qnx_irqbench.c
 */
export function crc32Ieee(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function policyToFlagBits(policy: BankruptcyPolicy): number {
  if (policy === 'CANCEL_BUDGET') return 1;
  if (policy === 'REBOOT') return 2;
  return 0;
}

export function buildKevRecordsFromResult(result: ComparisonResult, irqVector = 33): {
  header: KevHeader;
  records: KevRecord[];
} {
  const records: KevRecord[] = [];
  const { config, aps } = result;

  // Emit deterministic sample subset + all APS window slices & bankruptcy events
  const sampleStep = Math.max(1, Math.floor(aps.samples.length / 80));
  for (let i = 0; i < aps.samples.length; i += sampleStep) {
    const s = aps.samples[i];
    // INT_ENTER
    records.push({
      timestampNs: Math.max(0, s.timestampNs - s.latencyNs),
      eventClass: 0x02,
      eventId: 0x0010,
      partitionId: 0,
      threadId: 1,
      data0: irqVector,
      data1: 63
    });
    // IST_WAKE
    records.push({
      timestampNs: s.timestampNs,
      eventClass: 0x02,
      eventId: 0x0020,
      partitionId: 0,
      threadId: 1,
      data0: s.latencyNs,
      data1: s.missedDeadline ? 1 : 0
    });
  }

  for (const slot of aps.windowSlots) {
    const slotTsNs = slot.startUs * 1000;
    const partId =
      slot.owner === 'safety' ? 0 : slot.owner === 'sensor' ? 1 : slot.owner === 'telemetry' ? 2 : 0;

    records.push({
      timestampNs: slotTsNs,
      eventClass: 0x04,
      eventId: 0x0030,
      partitionId: partId,
      threadId: partId + 1,
      data0: slot.durationUs,
      data1: slot.throttledTelemetryUs
    });

    if (slot.criticalBorrowedUs > 0) {
      records.push({
        timestampNs: slotTsNs + 500,
        eventClass: 0x04,
        eventId: 0x0031,
        partitionId: 0,
        threadId: 1,
        data0: slot.criticalBorrowedUs,
        data1: config.criticalBudgetMs * 1000
      });
    }

    if (slot.bankruptcyEvent) {
      records.push({
        timestampNs: slotTsNs + 1000,
        eventClass: 0x04,
        eventId: 0x0032,
        partitionId: 0,
        threadId: 1,
        data0: policyToFlagBits(config.bankruptcyPolicy),
        data1: aps.watchdogHaltedAtUs ?? 0
      });
    }
  }

  records.sort((a, b) => a.timestampNs - b.timestampNs);

  const header: KevHeader = {
    magic: QIRQ_KEV_MAGIC,
    version: QIRQ_KEV_VERSION,
    windowMs: config.windowMs,
    cyclesPerSec: config.cyclesPerSec,
    recordCount: records.length,
    irqVector,
    flags: 1 | (policyToFlagBits(config.bankruptcyPolicy) << 1)
  };

  return { header, records };
}

export function encodeKevStream(header: KevHeader, records: KevRecord[]): Uint8Array {
  const payloadLen = KEV_HEADER_BYTES + records.length * KEV_RECORD_BYTES;
  const totalLen = payloadLen + KEV_TRAILER_BYTES;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  // Header (28 bytes, matches packed qirq_kev_header_t in qnx_irqbench.h)
  view.setUint32(0, header.magic >>> 0, true);
  view.setUint16(4, header.version & 0xffff, true);
  view.setUint16(6, header.windowMs & 0xffff, true);
  view.setBigUint64(8, BigInt(Math.max(0, Math.trunc(header.cyclesPerSec))), true);
  view.setUint32(16, records.length >>> 0, true);
  view.setUint32(20, header.irqVector >>> 0, true);
  view.setUint32(24, header.flags >>> 0, true);

  let offset = KEV_HEADER_BYTES;
  for (const rec of records) {
    view.setBigUint64(offset, BigInt(Math.max(0, Math.trunc(rec.timestampNs))), true);
    view.setUint16(offset + 8, rec.eventClass & 0xffff, true);
    view.setUint16(offset + 10, rec.eventId & 0xffff, true);
    view.setUint16(offset + 12, rec.partitionId & 0xffff, true);
    view.setUint16(offset + 14, rec.threadId & 0xffff, true);
    view.setUint32(offset + 16, rec.data0 >>> 0, true);
    view.setUint32(offset + 20, rec.data1 >>> 0, true);
    offset += KEV_RECORD_BYTES;
  }

  const crc = crc32Ieee(buf.subarray(0, payloadLen));
  view.setUint32(payloadLen, crc, true);
  return buf;
}

export function decodeKevStream(bytes: Uint8Array): KevDecodedStream {
  if (bytes.byteLength < KEV_HEADER_BYTES + KEV_TRAILER_BYTES) {
    throw new Error(`Invalid .kev stream length: ${bytes.byteLength} bytes`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== QIRQ_KEV_MAGIC) {
    throw new Error(`Invalid .kev magic: 0x${magic.toString(16)} (expected 0x${QIRQ_KEV_MAGIC.toString(16)})`);
  }

  const version = view.getUint16(4, true);
  const windowMs = view.getUint16(6, true);
  const cyclesPerSec = Number(view.getBigUint64(8, true));
  const recordCount = view.getUint32(16, true);
  const irqVector = view.getUint32(20, true);
  const flags = view.getUint32(24, true);

  const expectedLen = KEV_HEADER_BYTES + recordCount * KEV_RECORD_BYTES + KEV_TRAILER_BYTES;
  if (bytes.byteLength !== expectedLen) {
    throw new Error(
      `Corrupted .kev payload size: got ${bytes.byteLength} bytes, expected ${expectedLen} bytes`
    );
  }

  const payloadLen = expectedLen - KEV_TRAILER_BYTES;
  const storedCrc = view.getUint32(payloadLen, true);
  const computedCrc = crc32Ieee(bytes.subarray(0, payloadLen));

  const records: KevRecord[] = [];
  let offset = KEV_HEADER_BYTES;
  for (let i = 0; i < recordCount; i++) {
    records.push({
      timestampNs: Number(view.getBigUint64(offset, true)),
      eventClass: view.getUint16(offset + 8, true) as KevEventClass,
      eventId: view.getUint16(offset + 10, true) as KevEventId,
      partitionId: view.getUint16(offset + 12, true),
      threadId: view.getUint16(offset + 14, true),
      data0: view.getUint32(offset + 16, true),
      data1: view.getUint32(offset + 20, true)
    });
    offset += KEV_RECORD_BYTES;
  }

  return {
    header: {
      magic,
      version,
      windowMs,
      cyclesPerSec,
      recordCount,
      irqVector,
      flags
    },
    records,
    crc32: storedCrc,
    crcValid: storedCrc === computedCrc,
    byteLength: bytes.byteLength
  };
}

export function formatKevEventName(eventId: KevEventId): string {
  switch (eventId) {
    case 0x0010:
      return '_NTO_TRACE_INTENTER';
    case 0x0011:
      return '_NTO_TRACE_INTEXIT';
    case 0x0020:
      return 'IST_WAKE_DISPATCH';
    case 0x0021:
      return 'IST_INTR_UNMASK';
    case 0x0030:
      return 'APS_WINDOW_SLICE';
    case 0x0031:
      return 'APS_CRIT_BORROW';
    case 0x0032:
      return 'APS_BANKRUPTCY';
    default:
      return `EVT_0x${(eventId as number).toString(16)}`;
  }
}
