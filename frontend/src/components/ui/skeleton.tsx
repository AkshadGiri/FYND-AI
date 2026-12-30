import { cn } from "@/lib/utils";

export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn("block animate-pulse rounded bg-muted motion-reduce:animate-none", className)} />
);

/** Placeholder rows; `label` is announced to screen readers. */
export const SkeletonRows = ({ label, rows = 4, className = "h-9" }: { label: string; rows?: number; className?: string }) => (
  <div role="status" className="space-y-2">
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={className} />)}
  </div>
);

export const PageSkeleton = () => (
  <div className="space-y-6 p-6"><Skeleton className="h-8 w-48" /><SkeletonRows label="Loading page" rows={3} className="h-24" /></div>
);
