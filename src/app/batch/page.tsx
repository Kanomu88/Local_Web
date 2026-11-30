import { Suspense } from "react";
import { BatchProcessor } from "@/components/BatchProcessor";

export default function BatchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen bg-gray-100 font-mono text-sm">
          Loading Batch Studio...
        </div>
      }
    >
      <BatchProcessor />
    </Suspense>
  );
}
