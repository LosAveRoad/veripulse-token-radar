import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, canonicalJson } from './vendor/makefun-board.ts';
import './dashboard/model.js';

interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  [key: string]: unknown;
}

interface PipelineResult {
  as_of: string;
  source: string;
  floor_usd: number;
  checksum: string;
  ledger: Record<string, number>;
  verdict_counts: Record<string, number>;
  metrics: Record<string, unknown>;
  rows: BoardRow[];
  live_comps: unknown[];
  excluded_sample: unknown[];
}

interface VeriPulseApi {
  runPipeline: (snapshot: Snapshot, overrides?: Record<string, unknown>) => PipelineResult;
}

function parseArgs(argv: string[]): { input: string; output: string; skipDossier: boolean } {
  let input = '/input/snapshot.json';
  let output = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  let skipDossier = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--input' && i + 1 < argv.length) {
      input = argv[++i]!;
    } else if (arg === '--output' && i + 1 < argv.length) {
      output = argv[++i]!;
    } else if (arg === '--skip-dossier') {
      skipDossier = true;
    }
  }
  return { input: resolve(input), output: resolve(output), skipDossier };
}

function copyTreeClean(srcDir: string, dstDir: string): void {
  rmSync(dstDir, { recursive: true, force: true });
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  );
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeClean(srcPath, dstPath);
    } else if (entry.isFile()) {
      copyFileSync(srcPath, dstPath);
    }
  }
}

function validateBoard(snapshot: Snapshot, result: PipelineResult): void {
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const rows = result.rows;

  if (rows.length < 100 || rows.length > 4000) {
    throw new Error(`Invalid row count: ${rows.length} (expected 100..4000)`);
  }

  let prevVal = Infinity;
  let allSame = true;
  const firstVal = rows[0]!.implied_value_usd;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (!validSlugs.has(row.slug)) throw new Error(`Unknown slug in board: ${row.slug}`);
    if (seen.has(row.slug)) throw new Error(`Duplicate slug in board: ${row.slug}`);
    seen.add(row.slug);
    if (row.rank !== i + 1) throw new Error(`Rank mismatch at index ${i}: got ${row.rank}`);
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      throw new Error(`Invalid implied_value_usd for ${row.slug}: ${row.implied_value_usd}`);
    }
    if (row.implied_value_usd > prevVal) {
      throw new Error(`Non-monotonic implied_value_usd at rank ${row.rank} (${row.slug})`);
    }
    prevVal = row.implied_value_usd;
    if (row.implied_value_usd !== firstVal) allSame = false;

    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      throw new Error(`Invalid farm_steps count for ${row.slug}`);
    }
    for (const step of row.farm_steps) {
      const trimmed = typeof step === 'string' ? step.trim() : '';
      if (trimmed.length < 20 || trimmed.length > 600) {
        throw new Error(`Invalid farm_step length (${trimmed.length}) for ${row.slug}`);
      }
    }
  }

  if (allSame) throw new Error('All implied_value_usd values are identical');

  for (const wlSlug of snapshot.watchlist) {
    if (!seen.has(wlSlug)) throw new Error(`Watchlist slug missing from board: ${wlSlug}`);
  }
}

function main(): void {
  const { input, output, skipDossier } = parseArgs(process.argv.slice(2));
  const repoRoot = dirname(fileURLToPath(import.meta.url));
  const api = (globalThis as unknown as { VeriPulseModel?: VeriPulseApi }).VeriPulseModel;
  if (!api || typeof api.runPipeline !== 'function') {
    throw new Error('Failed to load shared VeriPulseModel from dashboard/model.js');
  }

  const snapshot = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
  const result = api.runPipeline(snapshot);
  validateBoard(snapshot, result);

  mkdirSync(output, { recursive: true });

  // Write canonical deterministic board.json
  const boardPayload = {
    schema: 'veripulse/board/v1',
    as_of: result.as_of,
    source: result.source,
    floor_usd: result.floor_usd,
    checksum: result.checksum,
    ledger: result.ledger,
    verdict_counts: result.verdict_counts,
    metrics: result.metrics,
    rows: result.rows,
  };
  writeFileSync(join(output, 'board.json'), canonicalJson(boardPayload) + '\n', 'utf8');

  // Write deterministic offline data.js beside dashboard/ (outside dashboard/ so dossier text stays 100% uncut source)
  const dataPayload = {
    snapshot,
    server_checksum: result.checksum,
    precomputed: result,
  };
  const dataJs = `window.__VERIPULSE_DATA__ = ${canonicalJson(dataPayload)};\n`;
  writeFileSync(join(output, 'data.js'), dataJs, 'utf8');

  // Copy dashboard/ and screenshots/ cleanly into output
  copyTreeClean(join(repoRoot, 'dashboard'), join(output, 'dashboard'));
  const shotsSrc = join(repoRoot, 'screenshots');
  try {
    if (lstatSync(shotsSrc).isDirectory()) {
      copyTreeClean(shotsSrc, join(output, 'screenshots'));
    }
  } catch {
    mkdirSync(join(output, 'screenshots'), { recursive: true });
  }

  if (!skipDossier) {
    const dossierBytes = buildDossier(output, { text_max_bytes: 65536 });
    writeFileSync(join(output, 'dossier.json'), dossierBytes);
  }
}

main();
