import { Suspense } from "react";
import { PreviewClient } from "@/components/PreviewClient";

export default function PreviewPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen bg-gray-100 font-mono text-sm">
          Loading Preview Studio...
        </div>
      }
    >
      <PreviewClient />
    </Suspense>
  );
}
