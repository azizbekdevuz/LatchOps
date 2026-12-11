import type { Locale } from './locale';

const prose: Readonly<Record<string, string>> = {
  'Verified facts': '검증된 근거',
  'Detailed verified assignments': '확인된 설정값 상세',
  'Interpretation': '충돌 해석',
  'Inferred risks': '예상되는 위험',
  'Uncertainties': '확인되지 않은 사항',
  'Developer decision': '개발자가 결정할 사항',
  'Inspect before resolving': '해결 전 점검',
  'Observed choices after inspection': '점검 후 선택할 수 있는 항목',
  'Observed choices': '확인된 선택지',
  'No validated model interpretation is available.': '검증된 모델 해석이 없습니다.',
  'No validated risk assessment is available.': '검증된 위험 평가가 없습니다.',
  'None cited.': '인용된 위험 근거가 없습니다.',
  'The captured sides disagree on configuration values.': '양쪽에서 확인된 설정값이 다릅니다.',
  'The captured hunk shows only part of the competing content.': '수집된 구간에는 충돌 내용의 일부만 포함되어 있습니다.',
  'The captured sides contain different text.': '양쪽에서 수집한 문구가 다릅니다.',
  'The cited evidence requires inspection before choosing a resolution.': '해결 방법을 결정하기 전에 인용된 근거를 추가로 점검해야 합니다.',
  'Possible: Choosing different environment values may change runtime behavior.': '가능성: 다른 환경 설정값을 선택하면 실행 동작이 달라질 수 있습니다.',
  'Possible: Choosing a different provider setting may change integration behavior.': '가능성: 다른 공급자 설정을 선택하면 연동 동작이 달라질 수 있습니다.',
  'The intended values are a developer decision.': '어느 값을 사용할지는 개발자가 결정해야 합니다.',
  'The omitted content cannot be determined from this capture.': '누락된 내용은 이번 수집 결과로 확인할 수 없습니다.',
  'The capture does not establish the original base values.': '공통 조상의 원래 값은 수집된 근거로 확인할 수 없습니다.',
  'The capture does not establish which wording is intended.': '어떤 문구를 사용하려는 의도였는지 확인할 수 없습니다.',
  'The cited evidence does not establish a complete resolution.': '인용 근거만으로 전체 해결 방법을 확정할 수 없습니다.',
  'The omitted conflict content remains unknown.': '누락된 충돌 내용은 아직 확인할 수 없습니다.',
  'The capture does not establish which values are intended.': '어느 값이 의도된 값인지 수집 내용으로 확인할 수 없습니다.',
  'Compare the masked settings locally. Keep credential values private.': '가려진 설정을 로컬에서 비교하세요. 인증 정보는 공개하지 마세요.',
  'Check missing or unverified settings against both index versions.': '누락되었거나 검증되지 않은 설정을 양쪽 인덱스 버전과 비교하세요.',
  'Compare the original hunk and both index versions for differences the capture could not verify.': '수집 과정에서 확인하지 못한 차이가 있는지 원본 충돌 구간과 양쪽 인덱스를 비교하세요.',
  'Inspect the unmerged index stages and compare the available versions before deciding whether to keep or remove the path.': '미병합 인덱스의 각 단계를 확인하고, 해당 경로를 유지할지 삭제할지 판단하기 전에 확인 가능한 버전을 비교하세요.',
  'Recapture all omitted unmerged paths.': '누락된 미병합 경로를 모두 다시 수집하세요.',
  'Recapture all omitted conflict blocks.': '누락된 충돌 구간을 모두 다시 수집하세요.',
  'Recapture this unparsed conflict item locally and compare the available index stages.': '파싱되지 않은 충돌을 로컬에서 다시 수집하고 확인 가능한 인덱스 단계를 비교하세요.',
  'Inspect the original conflict and its index entries locally before choosing a resolution.': '해결 방법을 선택하기 전에 원본 충돌과 인덱스 항목을 로컬에서 확인하세요.',
  'Which of the cited competing values should the resolution keep?': '인용된 값 중 어떤 값을 유지해야 하나요?',
  'Can you inspect the omitted conflict content before deciding which values to keep?': '유지할 값을 결정하기 전에 누락된 충돌 내용을 확인해 주세요.',
  'Which wording should the resolution keep or combine?': '어떤 문구를 유지하거나 합쳐야 하나요?',
  'Can you inspect the cited conflict evidence before deciding how to resolve it?': '해결 방법을 정하기 전에 인용된 근거를 확인해 주세요.',
  'Compare the quoted sides and decide which wording to keep or combine.': '인용된 양쪽 문구를 비교하고 유지하거나 합칠 부분을 결정하세요.',
  'Compare the shown values and decide which settings to keep; review any unknown values locally.': '표시된 값을 비교하고 유지할 설정을 결정하세요. 확인되지 않은 값은 로컬에서 점검하세요.',
  'Inspect the original captured hunks and compare index versions locally before deciding how to resolve them.': '해결 방법을 정하기 전에 원본 충돌 구간과 인덱스 버전을 로컬에서 비교하세요.',
  'Can you inspect the omitted hunk content before choosing the values to keep?': '유지할 값을 선택하기 전에 누락된 충돌 내용을 확인해 주세요.',
  'Which of the shown assignments should the resolution keep?': '표시된 설정 중 어떤 값을 유지할까요?',
};

const states: Readonly<Record<string, string>> = {
  observed: '확인됨', absent: '없음', unknown: '확인 불가',
  'observed value masked': '확인된 값 가림', 'complete hunk excerpt': '충돌 구간 전체 발췌',
};

function state(value: string): string {
  if (Object.hasOwn(states, value)) return states[value];
  const clipped = /^truncated(?: \((\d+) chars omitted\))?$/.exec(value);
  if (clipped) return clipped[1] ? `잘림 (${clipped[1]}자 누락)` : '잘림';
  return value;
}

function localizeLine(line: string): string {
  const citation = / \[(?:E\d+(?:, E\d+)*)?\]$/.exec(line)?.[0] ?? '';
  const text = citation ? line.slice(0, -citation.length) : line;
  if (Object.hasOwn(prose, text)) return prose[text] + citation;

  const coverage = /^Incomplete incident capture: (\d+) of (\d+) unmerged paths captured; (\d+) paths and (\d+) conflict blocks omitted\. Inspect the missing evidence before making an incident-wide decision\.$/.exec(text);
  if (coverage) {
    const [, captured, total, paths, blocks] = coverage;
    return `수집 범위 불완전: 미병합 경로 ${total}개 중 ${captured}개 수집. 경로 ${paths}개와 충돌 구간 ${blocks}개가 누락되었습니다. 전체 해결을 결정하기 전에 누락된 근거를 확인하세요.` + citation;
  }
  const replacements = [
    [/^Choose the displayed values to keep in (.+)\.$/, '$1: 표시된 값 중 유지할 설정을 선택하세요.'],
    [/^Choose or combine the displayed wording in (.+)\.$/, '$1: 표시된 문구를 선택하거나 합치세요.'],
    [/^(.+ — )Inspect the full (ours|theirs|ours and theirs) side of this truncated hunk\.$/, '$1잘린 충돌 구간의 $2 쪽 원문 전체를 확인하세요.'],
    [/^(.+) — (ours|theirs) excerpt: (.+)$/, '$1 — $2 쪽 발췌: $3'],
    [/^(.+) — no marker block captured; content unknown\. Index stages: base (observed|absent|unknown), ours (observed|absent|unknown), theirs (observed|absent|unknown)\.$/, ''],
    [/^Within the captured hunk: (\d+) verified differences; unknown values for listed keys — ours: (\d+), theirs: (\d+)\.$/, '수집한 구간에서 확인된 차이 $1개 · 표시된 키 중 값 미확인: ours $2개, theirs $3개.'],
  ] as const;
  for (const [pattern, replacement] of replacements) {
    const match = pattern.exec(text);
    if (!match) continue;
    if (!replacement) {
      const [, file, base, ours, theirs] = match;
      return `${file} — 충돌 표시가 수집되지 않아 내용을 확인할 수 없습니다. 인덱스 단계: base ${state(base)}, ours ${state(ours)}, theirs ${state(theirs)}.` + citation;
    }
    return text.replace(pattern, replacement) + citation;
  }
  const sides = /^(.+) — ours: ("(?:[^"\\]|\\.)*"|[^"]+?), theirs: ("(?:[^"\\]|\\.)*"|[^"]+)$/.exec(text);
  if (sides) {
    const [, location, ours, theirs] = sides;
    return `${location} — 현재 쪽(ours): ${state(ours)}, 들어오는 쪽(theirs): ${state(theirs)}` + citation;
  }
  const split = text.lastIndexOf(' — ');
  if (split !== -1) {
    const action = text.slice(split + 3);
    if (Object.hasOwn(prose, action)) return text.slice(0, split + 3) + prose[action] + citation;
  }
  // Unknown lines may contain original repository or historical model text.
  return line;
}

/** Translate renderer-owned labels and instructions. File paths, quoted values and citation IDs stay literal. */
export function localizeReviewText(locale: Locale, text: string): string {
  return locale === 'en' ? text : text.split('\n').map(localizeLine).join('\n');
}
