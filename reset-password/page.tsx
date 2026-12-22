import { Suspense } from "react";
import SupabasePasswordReset from "@/components/SupabasePasswordReset";
import { Loading } from "@/components/ui";

export default function ResetPasswordPage() {
  return <Suspense fallback={<Loading label="Récupération" />}><SupabasePasswordReset /></Suspense>;
}
