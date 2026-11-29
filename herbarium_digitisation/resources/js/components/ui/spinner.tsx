import { LoadingSpinner } from '@/components/loading-indicator';

// Thin wrapper kept so existing imports keep working: the spinner itself is the
// site-wide one from loading-indicator.tsx.
function Spinner({ className }: { className?: string }) {
  return <LoadingSpinner className={className} />
}

export { Spinner }
