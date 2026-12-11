import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { usd, type Reservation } from './experiment-budget';

type Entry = { caseId: string; runId: string; provider: string; model: string; reservedNanoUsd: number; at: string };
type Settlement = { caseId: string; estimatedCostUsd: number | null; status: string; at: string };
const validId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

/** Append-only reservations and outcomes. A stale lock or unsettled request fails closed. */
export function campaignLedger(directory: string, budgetUsd: number) {
  const meta = join(directory, 'campaign.json');
  const lock = join(directory, 'reserve.lock');
  const limit = Math.floor(Math.round(budgetUsd * 1e9) * 0.8);
  function read() {
    const names = readdirSync(directory);
    if (JSON.parse(readFileSync(meta, 'utf8')).budgetUsd !== budgetUsd) throw new Error('Campaign budget changed');
    let spent = 0;
    let outstanding = 0;
    let charged = 0;
    let unverifiable = 0;
    let requests = 0;
    const providerReservations: Record<string, number> = {};
    for (const name of names.filter((file) => file.endsWith('.reserved.json'))) {
      const entry = JSON.parse(readFileSync(join(directory, name), 'utf8')) as Entry;
      if (!validId(entry.caseId) || name !== entry.caseId + '.reserved.json' || !Number.isSafeInteger(entry.reservedNanoUsd) || entry.reservedNanoUsd < 0) {
        throw new Error('Invalid campaign reservation');
      }
      requests++;
      spent += entry.reservedNanoUsd;
      if (!['anthropic', 'openai', 'openrouter', 'groq', 'ollama'].includes(entry.provider)) throw new Error('Invalid campaign provider');
      providerReservations[entry.provider] = (providerReservations[entry.provider] ?? 0) + entry.reservedNanoUsd;
      const settled = entry.caseId + '.settled.json';
      if (!names.includes(settled)) { outstanding++; continue; }
      const result = JSON.parse(readFileSync(join(directory, settled), 'utf8')) as Settlement;
      if (result.caseId !== entry.caseId || result.estimatedCostUsd === null || !Number.isFinite(result.estimatedCostUsd)
          || result.estimatedCostUsd < 0 || Math.round(result.estimatedCostUsd * 1e9) > entry.reservedNanoUsd) unverifiable++;
      else charged += result.estimatedCostUsd;
    }
    return { requests, reservedNanoUsd: spent, reservedUsd: usd(spent), knownEstimatedCostUsd: charged, outstanding, unverifiable, providerReservations };
  }
  const write = (name: string, value: unknown) =>
    writeFileSync(join(directory, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', flush: true });
  return {
    totals() {
      try { return read(); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        // An empty journal is permitted; a damaged, existing journal is not.
        try { if (readdirSync(directory).length) throw new Error('Campaign metadata or reservation missing'); }
        catch (missing) { if ((missing as NodeJS.ErrnoException).code !== 'ENOENT') throw missing; }
        return { requests: 0, reservedNanoUsd: 0, reservedUsd: 0, knownEstimatedCostUsd: 0, outstanding: 0, unverifiable: 0, providerReservations: {} as Record<string, number> };
      }
    },
    reserve(entry: Omit<Entry, 'at' | 'reservedNanoUsd'>, value: Reservation, providerCapUsd?: number) {
      if (!validId(entry.caseId)) throw new Error('Invalid campaign case ID');
      mkdirSync(directory, { recursive: true });
      writeFileSync(lock, '', { flag: 'wx' });
      try {
        try { write('campaign.json', { budgetUsd }); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
        const totals = read();
        if (totals.outstanding || totals.unverifiable) throw new Error('Unreconciled campaign usage');
        if (totals.reservedNanoUsd + value.reservedNanoUsd > limit) throw new Error('Cumulative campaign budget exhausted');
        if (providerCapUsd !== undefined && (totals.providerReservations[entry.provider] ?? 0) + value.reservedNanoUsd > Math.round(providerCapUsd * 1e9)) {
          throw new Error('Cumulative provider budget exhausted');
        }
        write(entry.caseId + '.reserved.json', { ...entry, at: new Date().toISOString(), reservedNanoUsd: value.reservedNanoUsd });
      } finally {
        unlinkSync(lock);
      }
    },
    settle(result: Omit<Settlement, 'at'>) {
      if (!validId(result.caseId)) throw new Error('Invalid campaign case ID');
      readFileSync(join(directory, result.caseId + '.reserved.json'));
      write(result.caseId + '.settled.json', { ...result, at: new Date().toISOString() });
    },
  };
}
