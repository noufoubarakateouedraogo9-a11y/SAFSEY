import ProfileClient from "@/components/ProfileClient";

export default async function ProfileByIdPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let decoded = id;
  try { decoded = decodeURIComponent(id); } catch { /* identifiant brut */ }
  return <ProfileClient id={decoded} />;
}
