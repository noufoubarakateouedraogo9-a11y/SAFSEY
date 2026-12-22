import { Suspense } from "react";
import PublishClient from "@/components/PublishClient";
import { Loading } from "@/components/ui";

export default function PublishPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PublishClient />
    </Suspense>
  );
}
