import { Skeleton } from "@/components/ui/skeleton";

// Shown while the leads load: the shape of the page, so nothing jumps when the data arrives.
export default function LeadsLoading() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading leads">
      <div className="space-y-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-10 w-80 max-w-full" />
      <div className="space-y-2 rounded-xl border bg-card p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
