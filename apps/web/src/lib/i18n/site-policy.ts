import type { Locale } from './locale';

type Section = { id: string; title: string; body: string };
type Policy = { title: string; intro: string; sections: Section[] };

export const sitePolicies = {
  privacy: {
    en: {
      title: 'Privacy policy',
      intro: 'What LatchOps receives when you sign in, upload a Git snapshot, or request a private Review explanation.',
      sections: [
        { id: 'account', title: 'Accounts and cookies', body: 'Email registration uses your name, email and a password hash. Google and Kakao handle their own sign-in and share account information used to identify you in LatchOps. Session and language cookies keep you signed in and remember your language choice.' },
        { id: 'snapshots', title: 'Git snapshots', body: 'The CLI captures Git state from the repository you select. If you choose to upload a snapshot, LatchOps stores incident evidence and results for your signed-in workspace. A snapshot can include paths, branch names, commit messages and file excerpts. Inspect it before uploading and remove secrets and material you are not authorized to share.' },
        { id: 'ai', title: 'Private Review and AI', body: 'Private Review is run separately from the public site. It records evidence, consent and reviewer decisions. When Claude is configured and you consent, selected redacted evidence is sent to Anthropic for an explanation. Local Ollama can be configured as an alternative. Redaction reduces exposure but cannot guarantee that all sensitive material is removed.' },
        { id: 'requests', title: 'Stored records and requests', body: 'Signing out ends your session. Stored incidents and review records can still exist in the installation and its backups. For access or deletion requests, contact the operator of the installation you used. For the public site, use the project contact link below and ask for a private channel before sharing account or repository details.' },
      ],
    },
    ko: {
      title: '개인정보 처리방침',
      intro: '로그인하거나 Git 스냅샷을 올리거나 비공개 검토에서 AI 설명을 요청할 때 어떤 정보가 처리되는지 안내합니다.',
      sections: [
        { id: 'account', title: '계정 및 쿠키', body: '이메일로 가입하면 이름, 이메일 주소, 비밀번호 해시를 처리합니다. Google과 카카오는 자체 로그인 절차를 진행하며, LatchOps에서 사용자를 확인하는 데 필요한 계정 정보를 전달합니다. 쿠키는 로그인 상태와 사용자가 선택한 언어를 유지하는 데 사용됩니다.' },
        { id: 'snapshots', title: 'Git 스냅샷', body: 'CLI는 사용자가 지정한 저장소의 Git 상태를 수집합니다. 스냅샷을 업로드하면 로그인한 작업 공간에 충돌 근거와 분석 결과가 저장됩니다. 스냅샷에는 경로, 브랜치 이름, 커밋 메시지, 파일 일부가 포함될 수 있습니다. 업로드 전에 내용을 확인하고 비밀값이나 공유 권한이 없는 자료는 제외해 주세요.' },
        { id: 'ai', title: '비공개 검토와 AI', body: '비공개 Review는 공개 사이트와 분리되어 운영됩니다. 검토 근거, 동의 여부, 검토자의 결정을 기록합니다. Claude가 설정된 환경에서 사용자가 동의하면, 민감한 내용을 가린 일부 근거를 Anthropic에 보내 설명을 요청합니다. 로컬 Ollama를 사용할 수도 있습니다. 가림 처리를 해도 모든 민감한 내용이 제거된다고 보장할 수는 없습니다.' },
        { id: 'requests', title: '보관 기록과 문의', body: '로그아웃하면 로그인 세션이 종료됩니다. 저장된 충돌 및 검토 기록은 설치 환경과 백업에 남아 있을 수 있습니다. 열람이나 삭제를 요청하려면 이용한 환경의 운영자에게 문의해 주세요. 공개 사이트 문의는 아래 프로젝트 링크를 이용하되 계정이나 저장소 세부 정보는 비공개 연락 방법을 먼저 안내받은 뒤 전달해 주세요.' },
      ],
    },
  },
  terms: {
    en: {
      title: 'Terms of use',
      intro: 'Use LatchOps to understand a Git conflict, compare recovery options, and verify what changed.',
      sections: [
        { id: 'scope', title: 'Public and private features', body: 'The public site offers snapshot import, diagnosis, incident history and follow-up verification. Private Review adds evidence-based explanations, approval and isolated runs for supported demo scenarios. Imported repository snapshots are read-only in Review. LatchOps does not run recovery in your original repository.' },
        { id: 'responsibility', title: 'Repositories and access', body: 'Review or upload repositories only when you have permission to do so. Keep your password, CLI credentials and private Review tokens secure. Do not submit secrets, personal data or proprietary code unless sharing it is authorized and necessary.' },
        { id: 'approval', title: 'Human approval and verification', body: 'An AI explanation can be incomplete or wrong. Compare it with the source evidence before acting, especially when a snapshot is truncated. The model cannot grant approval or execute Git commands. A separate reviewer approves supported isolated runs. Verify the result and run relevant application tests before applying a recovery to your own repository.' },
        { id: 'availability', title: 'Availability and questions', body: 'LatchOps is an academic project. Features depend on the installation and available providers. AI explanations may be unavailable when the provider is unconfigured or its allowance runs out. Use the project contact link for questions about this service.' },
      ],
    },
    ko: {
      title: '이용약관',
      intro: 'LatchOps는 Git 충돌을 이해하고 복구 대안을 비교한 뒤 무엇이 바뀌었는지 확인하는 도구입니다.',
      sections: [
        { id: 'scope', title: '공개 기능과 비공개 기능', body: '공개 사이트에서는 스냅샷 가져오기, 충돌 진단, 기록 확인, 변경 후 검증을 할 수 있습니다. 비공개 Review에서는 근거 기반 설명과 승인 절차를 이용하고, 지원되는 예제에서 격리 복구를 실행할 수 있습니다. 실제 저장소에서 가져온 스냅샷은 Review에서 읽기 전용입니다. 원본 저장소에서는 복구를 실행하지 않습니다.' },
        { id: 'responsibility', title: '저장소 이용 권한', body: '검토하거나 업로드할 권한이 있는 저장소만 이용해 주세요. 비밀번호, CLI 인증 정보, 비공개 Review 토큰을 안전하게 관리해야 합니다. 공유할 권한이 있고 작업에 꼭 필요한 경우에만 민감한 자료를 제출해 주세요.' },
        { id: 'approval', title: '사용자 승인과 결과 확인', body: 'AI 설명은 일부 내용이 빠지거나 틀릴 수 있습니다. 특히 스냅샷이 잘린 경우 직접 원본 근거를 확인하세요. 모델은 승인하거나 Git 명령을 실행할 수 없습니다. 지원되는 격리 실행은 별도 검토자의 승인을 거칩니다. 실제 저장소에 복구를 적용하려면 결과를 검토하고 관련 애플리케이션 테스트를 실행하세요.' },
        { id: 'availability', title: '서비스 이용 및 문의', body: 'LatchOps는 학업 프로젝트입니다. 사용할 수 있는 기능은 설치 환경과 공급자 설정에 따라 달라집니다. 모델이 설정되지 않았거나 사용 한도가 소진되면 AI 설명을 이용할 수 없습니다. 서비스 관련 문의는 아래 프로젝트 링크를 이용해 주세요.' },
      ],
    },
  },
} satisfies Record<string, Record<Locale, Policy>>;

export type SitePolicy = keyof typeof sitePolicies;
