import { cookies } from "next/headers";
import AdminClient from "@/components/AdminClient";
import { AdminLogin } from "@/components/AdminDialog";
import { Alert, PageHeader } from "@/components/ui";
import { ADMIN_COOKIE, adminConfigured, verifyAdminSession } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!adminConfigured()) {
    return (
      <div className="page">
        <PageHeader title="Administration" />
        <div className="form-stack">
          <Alert>L’espace d’administration n’est pas configuré sur ce serveur.</Alert>
          <p className="subtext">Définissez la variable d’environnement <code>ADMIN_PASSWORD</code> (8 caractères minimum) pour activer l’accès.</p>
        </div>
      </div>
    );
  }
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!verifyAdminSession(token)) {
    return (
      <div className="page">
        <PageHeader title="Administration" />
        <div className="admin-login">
          <p className="subtext">Accès réservé à l’administrateur.</p>
          <AdminLogin />
        </div>
      </div>
    );
  }
  return <AdminClient />;
}
