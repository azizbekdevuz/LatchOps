import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { Header } from './Header';
import { SiteFooter } from './SiteFooter';
import { translator } from '@/lib/i18n/locale';
import { getUiLocale } from '@/lib/i18n/server';
import { sitePolicies, type SitePolicy } from '@/lib/i18n/site-policy';

export async function sitePolicyMetadata(policy: SitePolicy) {
  const { title, intro } = sitePolicies[policy][await getUiLocale()];
  return { title: `${title} | LatchOps`, description: intro };
}

export async function SitePolicyPage({ policy }: { policy: SitePolicy }) {
  const locale = await getUiLocale();
  const t = translator(locale);
  const { title, intro, sections } = sitePolicies[policy][locale];
  const Icon = policy === 'privacy' ? ShieldCheck : FileText;

  return (
    <>
      <Header />
      <main id="main-content" className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 sm:pt-16">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm">
          <ArrowLeft size={16} aria-hidden="true" />{t('Back to homepage')}
        </Link>
        <div className="mt-4 rounded-2xl border border-border-color bg-bg-secondary p-6 sm:p-10">
          <Icon size={32} className="text-accent-green" aria-hidden="true" />
          <h1 className="mt-4 text-3xl font-semibold sm:text-5xl">{title}</h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-text-secondary sm:text-lg">{intro}</p>
        </div>
        <div className="mt-8 grid min-w-0 gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <nav aria-label={t('On this page')} className="self-start rounded-xl border border-border-color bg-bg-secondary p-4 lg:sticky lg:top-24">
            <p className="mb-1 font-semibold">{t('On this page')}</p>
            <ul className="grid gap-x-5 sm:grid-cols-2 lg:grid-cols-1">
              {sections.map(({ id, title: label }) => (
                <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center text-sm">{label}</a></li>
              ))}
            </ul>
          </nav>
          <article className="min-w-0 divide-y divide-border-color rounded-xl border border-border-color bg-bg-secondary px-5 sm:px-8">
            {sections.map(({ id, title: label, body }) => (
              <section key={id} id={id} className="scroll-mt-24 py-6">
                <h2 className="text-xl font-semibold">{label}</h2>
                <p className="mt-2 break-words leading-relaxed text-text-secondary">{body}</p>
              </section>
            ))}
            <div className="py-4">
              <a className="inline-flex min-h-11 items-center" href="https://github.com/azizbekdevuz/LatchOps/issues">{t('Project contact')}</a>
            </div>
          </article>
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
