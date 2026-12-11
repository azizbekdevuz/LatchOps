import { createServer } from 'node:http';

let rejectNext = false;
let omitDecisionNext = false;
createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'offline-review-fixture' }] }));
    if (req.method === 'POST' && req.url === '/fixture/reject-next') {
      rejectNext = true;
      return res.end('{}');
    }
    if (req.method === 'POST' && req.url === '/fixture/omit-decision-next') {
      omitDecisionNext = true;
      return res.end('{}');
    }
    if (req.method !== 'POST' || req.url !== '/api/chat') {
      res.statusCode = 404;
      return res.end('{}');
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    const context = JSON.parse(input.messages.find((message) => message.role === 'user').content);
    const { eligibleFactIds: eligible, facts } = context;
    if (!input.format.properties.interpretation.properties.kind.enum.includes('inspection-required')
        || facts.some((fact) => ['assignment', 'text-difference'].includes(fact.kind)
          && ['ours', 'theirs'].some((side) => 'value' in fact[side] || 'excerpt' in fact[side]))) {
      throw new Error('Unexpected structured wire contract');
    }
    function pick(section, ...choices) {
      const kind = choices.find((candidate) => eligible[section][candidate]?.length);
      if (!kind) throw new Error('Mandatory section has no eligible references');
      return { kind, factIds: eligible[section][kind].slice(0, 6) };
    }
    const inspection = facts.some((fact) => fact.kind === 'capture-gap' || fact.kind === 'markerless'
      || (fact.kind === 'hunk' && ['ours', 'theirs'].some((side) => fact.sides[side].status === 'truncated')));
    const reply = {
      schemaVersion: context.schemaVersion,
      interpretation: pick('interpretation', ...(inspection ? ['inspection-required'] : []), 'text-difference', 'competing-values', 'inspection-required'),
      uncertainties: [pick('uncertainties', ...(inspection ? ['inspection-needed'] : []), 'intended-text', 'intended-values', 'inspection-needed')],
      humanDecisionNeeded: context.requiredDecisionEvidenceIds,
      risks: [],
    };
    if (rejectNext) {
      rejectNext = false;
      reply.interpretation.factIds = ['F' + '0'.repeat(24)];
    }
    if (omitDecisionNext) {
      omitDecisionNext = false;
      reply.humanDecisionNeeded.chooseObserved = [];
    }
    res.end(JSON.stringify({ message: { content: JSON.stringify(reply) }, done: true, done_reason: 'stop', prompt_eval_count: 120, eval_count: 60 }) + '\n');
  } catch {
    res.statusCode = 422;
    res.end('{}');
  }
}).listen(Number(process.env.REVIEW_E2E_MODEL_PORT), '127.0.0.1');
