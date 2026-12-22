import { Suspense } from "react";
import MessagesClient from "@/components/MessagesClient";
import { Loading } from "@/components/ui";

export default function MessagesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <MessagesClient />
    </Suspense>
  );
}
