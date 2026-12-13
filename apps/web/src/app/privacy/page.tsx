import { SitePolicyPage, sitePolicyMetadata } from '@/components/SitePolicyPage';

export const generateMetadata = () => sitePolicyMetadata('privacy');

export default function PrivacyPage() {
  return <SitePolicyPage policy="privacy" />;
}
