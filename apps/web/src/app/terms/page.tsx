import { SitePolicyPage, sitePolicyMetadata } from '@/components/SitePolicyPage';

export const generateMetadata = () => sitePolicyMetadata('terms');

export default function TermsPage() {
  return <SitePolicyPage policy="terms" />;
}
