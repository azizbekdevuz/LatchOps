import { localizeLabel, translator } from '@/lib/i18n/locale';
import { getUiLocale } from '@/lib/i18n/server';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { Header } from '@/components/Header';
import { Reveal } from '@/components/Reveal';
import { isReviewEnabled } from '@/lib/review/enabled';

const CAPABILITIES = [
  {
    index: '01',
    title: 'Local Git diagnostics',
    body: 'Capture Git status and conflict evidence locally, then classify the incident from the snapshot.',
    signal: 'classifier',
  },
  {
    index: '02',
    title: 'Signed-in incident room',
    body: 'Import a snapshot, inspect the detected conflict and its recovery options, and keep the incident in your history.',
    signal: 'incident history',
  },
  {
    index: '03',
    title: 'Recovery tree',
    body: 'Review the plan’s prerequisites, alternatives and warnings. Upload a fresh snapshot to check the result of work performed in your repository.',
    signal: 'planner',
  },
  {
    index: '04',
    title: 'Private Recovery Review',
    body: 'Review cited evidence and optional AI explanations. An approved plan can run on a supported fixture in an isolated Git workspace.',
    signal: 'verifier',
  },
];

const STEPS = [
  {
    step: '1',
    title: 'Capture',
    body: 'Run the CLI from the repository you want to inspect. It reads Git state and writes a snapshot file.',
    code: 'lops snapshot',
  },
  {
    step: '2',
    title: 'Diagnose',
    body: 'Sign in and upload the JSON to see the diagnosis and advisory recovery plan. A CLI token is optional for this file upload.',
    code: 'snapshot.json',
  },
  {
    step: '3',
    title: 'Recover',
    body: 'Check a fresh snapshot in the incident room after making changes locally. Use private Review to test approval and isolated recovery.',
  },
];

const DESIGN_ROWS = [
  { layer: 'Snapshot schema', deterministic: 'Zod validation', llm: '—' },
  { layer: 'Signal extraction', deterministic: 'Rules on status, reflog, conflicts', llm: '—' },
  { layer: 'Classification', deterministic: 'Rule-based + schema', llm: '—' },
  { layer: 'Plan structure', deterministic: 'Validated recovery alternatives', llm: '—' },
  { layer: 'Verification', deterministic: 'Signal diff vs plan', llm: '—' },
];

export default async function LandingPage() {
  const locale = await getUiLocale();
  const t = translator(locale);
  const label = (value: string) => localizeLabel(locale, value);
  const reviewEnabled = isReviewEnabled();
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen bg-bg-primary">
      <Header />

      {/* ============ Hero ============ */}
      <section className="relative overflow-hidden">
        <div className="aurora" aria-hidden="true" />
        <div className="absolute inset-0 bg-grid pointer-events-none" aria-hidden="true" />

        <div className="relative max-w-7xl mx-auto px-4 pt-12 pb-16 sm:px-6 sm:pt-20 sm:pb-24 lg:pt-28 lg:pb-32">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            {/* Copy */}
            <div className="min-w-0 lg:col-span-6">
              <Reveal>
                <p className="font-mono text-xs uppercase tracking-[0.25em] text-accent-green mb-6 flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-green pulse-dot" />
                  {t("Git evidence and recovery plans")}
                </p>
              </Reveal>

              <Reveal delay={80}>
                <h1 className="font-display text-[2.6rem] leading-[1.05] sm:text-6xl lg:text-[4.2rem] font-bold tracking-tight text-text-primary">
                  {t('Recover from Git conflicts with evidence')}
                </h1>
              </Reveal>

              <Reveal delay={160}>
                <p className="mt-7 text-lg text-text-secondary max-w-xl leading-relaxed">
                  {t("Capture a Git snapshot and inspect the conflict, recovery options and verification results. Private Recovery Review adds evidence-based explanations and an approval workflow.")}
                </p>
              </Reveal>

              <Reveal delay={240}>
                <div className="mt-9 flex flex-wrap items-center gap-4">
                  {reviewEnabled ? <Link
                    href="/review"
                    className="btn btn-primary px-7 py-3 text-base no-underline hover:no-underline"
                  >
                    {t("Review a merge")}
                  </Link> : null}
                  <Link
                    href="/dashboard"
                    className="btn px-7 py-3 text-base no-underline hover:no-underline"
                  >
                    {t("Open incident room")}
                  </Link>
                  <a
                    href="#how-it-works"
                    className="btn px-7 py-3 text-base no-underline hover:no-underline"
                  >
                    {t("See the workflow")}
                  </a>
                </div>
                <p className="mt-3 text-xs text-text-muted max-w-xl">
                  {t(reviewEnabled ? "Use Recovery Review in this environment to examine evidence. The incident room requires a web account."
                    : "The incident room on this site requires sign-in. Approval and isolated execution are available in private Recovery Review.")}
                </p>
              </Reveal>
            </div>

            {/* Terminal */}
            <div className="min-w-0 lg:col-span-6">
              <Reveal delay={200}>
                <div className="lift relative rounded-xl border border-border-color bg-bg-secondary/90 backdrop-blur shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]">
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-border-color">
                    <span className="w-2.5 h-2.5 rounded-full bg-accent-red/70" />
                    <span className="w-2.5 h-2.5 rounded-full bg-accent-yellow/70" />
                    <span className="w-2.5 h-2.5 rounded-full bg-accent-green/70" />
                    <span className="ml-3 font-mono text-xs text-text-muted">lops</span>
                  </div>
                  <pre className="!bg-transparent !border-0 p-6 text-[13px] leading-relaxed overflow-x-auto">
                    <code>{'$ npm install -g latchops\n$ lops snapshot --output snapshot.json'}</code>
                  </pre>
                  <div className="border-t border-border-color px-6 py-4">
                    <a href="https://www.npmjs.com/package/latchops" className="text-sm text-accent-green hover:underline">
                      {t('Install the CLI')}
                    </a>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      <div className="hairline" />

      {/* ============ Capabilities — editorial ledger ============ */}
      <section id="capabilities" className="relative">
        <div className="max-w-7xl mx-auto px-6 py-24">
          <div className="grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-4">
              <Reveal>
                <p className="font-mono text-xs uppercase tracking-[0.25em] text-text-muted mb-4">
                  {t("Capabilities")}
                </p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-text-primary leading-tight">
                  {t("Git evidence and incident records")}
                </h2>
                <p className="mt-5 text-text-secondary leading-relaxed">
                  {t("Capture locally, then choose the signed-in incident room or the private recovery workflow.")}
                </p>
              </Reveal>
            </div>

            <div className="lg:col-span-8">
              <ul className="divide-y divide-border-color border-y border-border-color">
                {CAPABILITIES.map((cap, i) => (
                  <Reveal key={cap.index} delay={i * 90} as="li">
                    <div className="group grid sm:grid-cols-12 gap-3 sm:gap-6 py-7 px-2 sm:items-baseline transition-colors duration-300 hover:bg-bg-secondary/60 rounded-lg">
                      <span className="sm:col-span-1 font-mono text-sm text-accent-green/70 group-hover:text-accent-green transition-colors">
                        {cap.index}
                      </span>
                      <div className="sm:col-span-8">
                        <h3 className="font-display text-lg font-semibold text-text-primary mb-1.5">
                          {label(cap.title)}
                        </h3>
                        <p className="text-sm text-text-secondary leading-relaxed">{label(cap.body)}</p>
                      </div>
                      <span className="sm:col-span-3 sm:text-right font-mono text-[11px] uppercase tracking-[0.18em] text-text-muted group-hover:text-accent-blue transition-colors">
                        {label(cap.signal)}
                      </span>
                    </div>
                  </Reveal>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <div className="hairline" />

      {/* ============ How it works — rail ============ */}
      <section id="how-it-works" className="relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 py-24">
          <Reveal>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-text-muted mb-4 text-center">
              {t("Workflow")}
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-text-primary text-center">
              {t("Capture, diagnose and verify")}
            </h2>
            <p className="mt-4 text-text-secondary text-center max-w-xl mx-auto">
              {t("Full traceability from terminal to incident room.")}
            </p>
          </Reveal>

          <div className="mt-16 grid md:grid-cols-3 gap-px bg-border-color rounded-xl overflow-hidden border border-border-color">
            {STEPS.map((s, i) => (
              <Reveal key={s.step} delay={i * 120}>
                <div className="h-full bg-bg-secondary p-8 flex flex-col gap-4 transition-colors duration-300 hover:bg-bg-tertiary/70">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-5xl font-bold text-border-strong select-none">
                      {s.step}
                    </span>
                    {s.code && <code className="font-mono text-[11px] text-accent-green border border-accent-green/25 rounded-full px-3 py-1 bg-accent-green/5">
                      {s.code}
                    </code>}
                  </div>
                  <h3 className="font-display text-xl font-semibold text-text-primary">{label(s.title)}</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">{label(s.body)}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <p className="mt-5 text-sm text-text-secondary">
            {t('CLI uploads to this site require a token issued through the API. You can upload snapshot JSON in the signed-in dashboard without a CLI token.')}
          </p>
        </div>
      </section>

      <div className="hairline" />

      {/* ============ Deterministic-first ============ */}
      <section className="relative">
        <div className="max-w-5xl mx-auto px-6 py-24">
          <Reveal>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-text-muted mb-4">
              {t("State engine")}
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-text-primary">
              {t("Deterministic first. LLM where it adds clarity.")}
            </h2>
            <p className="mt-4 text-text-secondary max-w-2xl leading-relaxed">
              {t("Git rules classify incidents, generate plans and verify repository state. With consent, private Review can add an explanation that cites the captured evidence.")}
            </p>
          </Reveal>

          <Reveal delay={140}>
            <div className="mt-10 overflow-x-auto rounded-xl border border-border-color">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-bg-secondary text-left">
                    <th className="px-5 py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] text-text-muted font-medium">{t("Layer")}</th>
                    <th className="px-5 py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] text-accent-green font-medium">{t("Deterministic")}</th>
                    <th className="px-5 py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] text-text-muted font-medium">{t("LLM role")}</th>
                  </tr>
                </thead>
                <tbody>
                  {DESIGN_ROWS.map((row) => (
                    <tr
                      key={label(row.layer)}
                      className="border-t border-border-color transition-colors hover:bg-bg-secondary/60"
                    >
                      <td className="px-5 py-3.5 text-text-primary font-medium">{label(row.layer)}</td>
                      <td className="px-5 py-3.5 text-text-secondary">{label(row.deterministic)}</td>
                      <td className="px-5 py-3.5 text-text-muted">{label(row.llm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ CTA ============ */}
      <section className="relative overflow-hidden">
        <div className="aurora" aria-hidden="true" />
        <div className="relative max-w-3xl mx-auto px-6 py-28 text-center">
          <Reveal>
            <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-text-primary leading-tight">
              {t('Try the private Review workflow locally')}
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <p className="mt-6 text-text-secondary max-w-xl mx-auto leading-relaxed">
              {t("The source download includes a local Review guide and sample conflicts for testing the approval and recovery workflow.")}
            </p>
          </Reveal>
          <Reveal delay={220}>
            <div className="mt-9">
              <a
                href="https://github.com/azizbekdevuz/LatchOps/releases/latest"
                className="btn btn-primary px-8 py-3.5 text-base no-underline hover:no-underline"
              >
                {t("Download source and local setup guide")}
              </a>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ Footer ============ */}
      <footer className="border-t border-border-color">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col items-center sm:items-start gap-2">
            <BrandLogo className="h-7 w-auto" />
            <p className="font-mono text-xs text-text-muted">{t("Evidence-backed Git recovery")}</p>
          </div>
        </div>
      </footer>
    </main>
  );
}
