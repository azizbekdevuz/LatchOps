import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { MAX_CONFLICT_BLOCKS, type ConflictBlock, type ConflictIndexStages, type UnmergedFile } from '@latchops/schema';

const MAX_BLOCKS_PER_FILE = MAX_CONFLICT_BLOCKS;
/** Scan past the stored cap so omitted blocks can be counted. A hit here means "at least one more". */
const MAX_BLOCKS_SCAN = 40;
const CONTEXT_LINES = 10;
const MAX_BLOCK_SIZE = 2_000; // characters

export interface ExtractConflictsOptions {
  /** Absolute repository root; unmerged paths are resolved against it. */
  repoRoot: string;
  /** Repo-relative unmerged file paths (already truncated to a safe count by the caller). */
  unmergedPaths: string[];
  indexStages?: ReadonlyMap<string, ConflictIndexStages>;
}

/**
 * Extract conflict blocks (`<<<<<<<` / `=======` / `>>>>>>>`) from unmerged
 * files. Reads file contents directly from disk (read-only) and normalizes
 * line endings. Unicode paths are handled by resolving the path with `resolve`
 * and reading with the default utf8 decoder.
 */
export interface ConflictExtraction {
  files: UnmergedFile[];
  omittedConflictBlocks: number;
}

export function extractConflicts(options: ExtractConflictsOptions): ConflictExtraction {
  const files: UnmergedFile[] = [];
  let omittedConflictBlocks = 0;

  for (const filePath of options.unmergedPaths) {
    const indexStages = options.indexStages?.get(filePath);
    const markerless = { path: filePath, conflictBlocks: [], ...(indexStages ? { indexStages } : {}) };
    try {
      const root = realpathSync(options.repoRoot);
      const fullPath = realpathSync(resolve(root, filePath));
      const rel = relative(root, fullPath);
      if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || !statSync(fullPath).isFile()) {
        files.push(markerless);
        continue;
      }
      const bytes = readFileSync(fullPath);
      if (bytes.includes(0)) {
        files.push(markerless);
        continue;
      }
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
      const found = extractConflictBlocks(content);
      const kept = found.slice(0, MAX_BLOCKS_PER_FILE);
      omittedConflictBlocks += found.length - kept.length;
      if (found.length >= MAX_BLOCKS_SCAN) omittedConflictBlocks += 1;
      files.push(kept.length ? { path: filePath, conflictBlocks: kept } : markerless);
    } catch {
      files.push(markerless);
    }
  }

  return { files, omittedConflictBlocks };
}

export function extractConflictBlocks(content: string): ConflictBlock[] {
  const lines = content.split('\n');
  const blocks: ConflictBlock[] = [];

  let i = 0;
  while (i < lines.length && blocks.length < MAX_BLOCKS_SCAN) {
    if (lines[i].startsWith('<<<<<<<')) {
      const startLine = i;
      let separatorLine = -1;
      let endLine = -1;

      for (let j = i + 1; j < lines.length; j++) {
        if (separatorLine === -1 && lines[j].startsWith('=======')) {
          separatorLine = j;
        } else if (lines[j].startsWith('>>>>>>>') && separatorLine !== -1) {
          endLine = j;
          break;
        }
      }

      if (separatorLine !== -1 && endLine !== -1) {
        const oursContent = truncate(lines.slice(startLine + 1, separatorLine).join('\n'));
        const theirsContent = truncate(lines.slice(separatorLine + 1, endLine).join('\n'));
        const contextStart = Math.max(0, startLine - CONTEXT_LINES);
        const contextEnd = Math.min(lines.length, endLine + CONTEXT_LINES + 1);
        const context = truncate(lines.slice(contextStart, contextEnd).join('\n'));

        blocks.push({
          startLine: startLine + 1, // 1-indexed for display
          endLine: endLine + 1,
          oursContent,
          theirsContent,
          context,
        });

        i = endLine + 1;
        continue;
      }
    }
    i++;
  }

  return blocks;
}

function truncate(text: string): string {
  if (text.length <= MAX_BLOCK_SIZE) return text;
  // Drop the cut line so downstream redaction never sees a partial credential.
  const prefix = text.slice(0, MAX_BLOCK_SIZE);
  return prefix.slice(0, prefix.lastIndexOf('\n') + 1) + '... [truncated]';
}
