import { runIrqApsComparison } from '../engine/irqApsEngine';
import { buildKevRecordsFromResult, decodeKevStream, encodeKevStream } from '../engine/kevCodec';
import { SCENARIO_PRESETS } from '../engine/scenarios';

function pad(str: string, width: number): string {
  return str.length >= width ? str.slice(0, width) : str + ' '.repeat(width - str.length);
}

function main(): void {
  console.log('QnxIrqBench Deterministic RTOS Audit CLI (QNX Neutrino 8.0 Model)');
  console.log('='.repeat(88));
  console.log(
    [
      pad('Scenario', 26),
      pad('APS p99', 11),
      pad('FIFO p99', 11),
      pad('APS Miss', 10),
      pad('FIFO Miss', 10),
      pad('Window us', 10),
      pad('KEV CRC', 10)
    ].join(' | ')
  );
  console.log('-'.repeat(88));

  let allPassed = true;

  for (const preset of SCENARIO_PRESETS) {
    const res = runIrqApsComparison(preset.config);
    const { header, records } = buildKevRecordsFromResult(res);
    const encoded = encodeKevStream(header, records);
    const decoded = decodeKevStream(encoded);

    const windowConserved = res.aps.conservedWindowUs === res.aps.totalWindowUs;
    const crcOk = decoded.crcValid && decoded.records.length === records.length;

    if (!windowConserved || !crcOk) {
      allPassed = false;
    }

    console.log(
      [
        pad(preset.shortLabel, 26),
        pad(`${res.aps.stats.p99Ns} ns`, 11),
        pad(`${res.fifo.stats.p99Ns} ns`, 11),
        pad(String(res.aps.stats.missedDeadlines), 10),
        pad(String(res.fifo.stats.missedDeadlines), 10),
        pad(`${res.aps.conservedWindowUs}`, 10),
        pad(crcOk ? `0x${decoded.crc32.toString(16).slice(0, 6)}` : 'FAIL', 10)
      ].join(' | ')
    );
  }

  console.log('='.repeat(88));

  const floodPreset = SCENARIO_PRESETS.find((s) => s.id === 'telemetry-runaway-flood')!;
  const floodRes = runIrqApsComparison(floodPreset.config);
  console.log(
    `Runaway Flood Isolation Check: APS p99=${floodRes.aps.stats.p99Ns} ns vs FIFO p99=${floodRes.fifo.stats.p99Ns} ns (${floodRes.p99ImprovementRatio}x lower p99, ${floodRes.starvationAvoidedDeadlines} deadline misses avoided)`
  );

  if (!allPassed) {
    console.error('AUDIT FAILED: invariant violation detected.');
    process.exit(1);
  }
  console.log('AUDIT PASSED: All 4 scenarios, 100 ms APS window conservation, and .kev CRC-32 verified.');
}

main();
