"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, CircleDashed, Compass, LogIn, MessageCircle, Settings, SquarePlus, UserRound, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Avatar } from "@/components/ui";
import Logo from "@/components/Logo";

const items = [
  { href: "/", label: "Découvrir", Icon: Compass },
  { href: "/stories", label: "Stories", Icon: CircleDashed },
  { href: "/publish", label: "Publier", Icon: SquarePlus, protect: "publier" },
  { href: "/messages", label: "Messages", Icon: MessageCircle, protect: "écrire et accéder aux messages" },
  { href: "/profile", label: "Profil", Icon: UserRound },
];

export default function BottomNav() {
  const path = usePathname();
  const router = useRouter();
  const { me, status, supabaseEmail, device, unread, daysLeft, settingsOpen, openSettings, closeSettings, openAuth, requireAuth, visit, logout } = useApp();
  const showSettings = path === "/settings" || settingsOpen;
  const toggle = () => {
    if (path === "/settings") { closeSettings(); visit("/"); }
    else if (settingsOpen) closeSettings();
    else openSettings();
  };
  return (
    <aside className="navigation" aria-label="Menu principal">
      <div className="nav-logo"><Logo /></div>
      <nav className="nav-list" aria-label="Navigation principale">
        {items.map(({ href, Icon, label, protect }) => {
          const active = path === href || (href !== "/" && path.startsWith(`${href}/`));
          const publish = href === "/publish";
          return (
            <Link href={href} key={href} prefetch={false} className={`nav-item${publish ? " publish" : ""}`}
              aria-current={active ? "page" : undefined} aria-label={label}
              onClick={(event) => {
                if (protect) {
                  event.preventDefault();
                  requireAuth(() => router.push(href), `Inscrivez-vous pour ${protect}.`);
                } else if (active && href === "/") {
                  document.querySelector(".feed-scroll")?.scrollTo({ top: 0 });
                }
              }}>
              <span className="nav-symbol">
                <Icon size={24} strokeWidth={active ? 2.25 : 1.9} />
                {href === "/stories" && <span className="story-core" />}
                {publish && <Plus className="mobile-plus" size={26} />}
                {href === "/messages" && device.messages && unread > 0 && <b className="unread-badge">{Math.min(unread, 99)}</b>}
              </span>
              <span className="nav-text">{label}</span>
            </Link>
          );
        })}
        <div className="nav-rule" />
        <button type="button" className="nav-item settings-link" onClick={toggle} aria-controls="settings-panel" aria-expanded={showSettings}>
          <Settings size={24} strokeWidth={1.9} /><span>Paramètres</span>
        </button>
      </nav>
      <div className="nav-account">
        {me ? (
          <button className="account-overview" onClick={() => openSettings("account")} aria-label="Mon compte">
            <Avatar src={me.avatar} name={me.name} size={44} />
            <span><strong>{me.name}</strong><span>{status === "trial" ? `Essai découverte · ${daysLeft} j` : status === "locked" ? "Abonnement requis" : status === "active" ? `${me.planTier === "premium" ? "Premium" : "Standard"} · ${daysLeft} j` : status === "expired" ? "Abonnement expiré" : "Compte restreint"}</span></span>
          </button>
        ) : supabaseEmail ? (
          <div className="flex flex-col gap-2 text-center">
            <span className="text-sm">Connexion en cours · {supabaseEmail}</span>
            <Link className="button outline full" href="/auth/finish">Finaliser la connexion</Link>
            <button className="button login-button full" type="button" onClick={() => void logout()}>Se déconnecter</button>
          </div>
        ) : (
          <>
            <button className="button primary full" type="button" onClick={() => openAuth("register")}>S’inscrire <ArrowUpRight size={19} /></button>
            <button className="button login-button full" type="button" onClick={() => openAuth("login")}><LogIn size={18} /> Se connecter</button>
          </>
        )}
        {me && supabaseEmail && <button className="link-text text-xs" type="button" onClick={() => void logout()}>Se déconnecter</button>}
      </div>
    </aside>
  );
}
