import { expect, it } from 'vitest';
import { localizeLabel, readLocale, translator } from './locale';
import { localizeReviewText } from './review-text';
import { localizeRunbook } from './runbook';
import { KNOWLEDGE_BASE } from '@/lib/review/knowledge';

it('defaults to Korean and accepts only the explicit English preference', () => {
  expect([undefined, '', 'en-US', '<script>', 'ko', 'en'].map(readLocale)).toEqual(['ko', 'ko', 'ko', 'ko', 'ko', 'en']);
  expect(translator('ko')('Review')).toBe('복구 검토');
  expect(translator('en')('Review')).toBe('Review');
  expect(localizeLabel('ko', 'src/review.ts')).toBe('src/review.ts');
  expect(localizeLabel('ko', 'toString')).toBe('toString');
});

it('localizes verified Review presentation while preserving paths, quoted values and citations', () => {
  const report = [
    'Verified facts',
    'src/결제.ts LABEL — ours: "observed value masked", theirs: "결제가 완료되었습니다." [E3]',
    'src/결제.ts hunk 1 — Compare the masked settings locally. Keep credential values private. [E3]',
    'unrecognized raw technical detail',
  ].join('\n');
  const korean = localizeReviewText('ko', report);
  expect(korean).toContain('검증된 근거');
  expect(korean).toContain('src/결제.ts LABEL — 현재 쪽(ours): "observed value masked", 들어오는 쪽(theirs): "결제가 완료되었습니다." [E3]');
  expect(korean).toContain('src/결제.ts hunk 1 — 가려진 설정을 로컬에서 비교하세요. 인증 정보는 공개하지 마세요. [E3]');
  expect(korean).toContain('unrecognized raw technical detail');
  expect(localizeReviewText('en', report)).toBe(report);
});

it('localizes every runbook entry for display without mutating retrieval content', () => {
  for (const entry of KNOWLEDGE_BASE) {
    const korean = localizeRunbook('ko', entry);
    expect(korean).toMatchObject({ id: entry.id, reference: entry.reference });
    expect(korean.title).toMatch(/[가-힣]/);
    expect(korean.text).toMatch(/[가-힣]/);
    expect(localizeRunbook('en', entry)).toBe(entry);
  }
});
