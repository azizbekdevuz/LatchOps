export function isReviewEnabled(): boolean {
  return !process.env.VERCEL && (process.env.NODE_ENV !== 'production' || process.env.REVIEW_LOCAL_ENABLED === 'true');
}
