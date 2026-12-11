export type RecoveryVerdict = 'VERIFIED' | 'FAILED';

export interface ExecEvidence {
  display: string;
  executable: string;
  args: string[];
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  source: 'plan' | 'demo_orchestration' | 'setup' | 'inspect';
}

export interface ExecOptions {
  allowFail?: boolean;
  source?: ExecEvidence['source'];
  timeoutMs?: number;
  /** Cancels the running Git process. The runner sends SIGTERM and then SIGKILL. */
  signal?: AbortSignal;
  /** Redact command output before truncating a persisted execution trace. */
  redactOutput?: boolean;
  /** Machine capture must retain complete NUL-delimited output within the Git runner's own byte limit. */
  machineOutput?: boolean;
}

/** Local throwaway repository. Remote sandboxes are not part of this product. */
export interface GitWorkspace {
  kind: 'local';
  repoRoot: string;
  execGit(args: readonly string[], opts?: ExecOptions): Promise<ExecEvidence>;
  writeFile(relPath: string, content: string): Promise<void>;
  readFile(relPath: string): Promise<string>;
  exists(relPath: string): Promise<boolean>;
  dispose(): Promise<{ cleanedUp: boolean; error?: string }>;
}
