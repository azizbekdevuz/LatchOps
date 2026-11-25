export function classifyCommand(command) {
  const text = String(command || '');
  const rules = [
    { pattern: /\bgit(?:\.exe)?\s+push\b/i, reason: 'Git push is not part of the local review loop.' },
    { pattern: /\bgit(?:\.exe)?\s+reset\s+--hard\b/i, reason: 'Hard reset would discard work.' },
    { pattern: /\bgit(?:\.exe)?\s+clean\b/i, reason: 'git clean would delete untracked files.' },
    { pattern: /\bgit(?:\.exe)?\s+filter-branch\b|\bgit(?:\.exe)?\s+rebase\b/i, reason: 'History rewrite is outside this workflow.' },
    { pattern: /\b(vercel|wrangler|flyctl|kubectl|terraform)\b[^\n]*\b(deploy|apply)\b/i, reason: 'Deployment commands are not automatic.' },
    { pattern: /trainium|latchops\.dev|api\.anthropic\.com/i, reason: 'That target is outside the local review workflow.' },
  ];
  const hit = rules.find((rule) => rule.pattern.test(text));
  if (!hit) return { permission: 'allow' };
  return {
    permission: 'deny',
    user_message: hit.reason,
    agent_message: `${hit.reason} The review workflow does not push, deploy, rewrite history, or call Trainium, the VPS, or the university Anthropic API.`,
  };
}
