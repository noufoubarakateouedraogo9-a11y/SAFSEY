import { Suspense } from "react";
import SupabaseFinish from "@/components/SupabaseFinish";
import { Loading } from "@/components/ui";

export default function FinishPage() {
  return <Suspense fallback={<Loading label="Connexion en cours" />}><SupabaseFinish /></Suspense>;
}
