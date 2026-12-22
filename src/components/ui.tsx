"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { BadgeCheck, LoaderCircle, Settings, UserRound } from "lucide-react";

/** Badge bleu officiel affiché sur les profils Premium (Découvrir, profil, messages). */
export function PremiumBadge({ size = 19, className = "" }: { size?: number; className?: string }) {
  return (
    <BadgeCheck
      className={`premium-badge ${className}`}
      size={size}
      fill="#1d9bf0"
      stroke="#fff"
      strokeWidth={2.1}
      role="img"
      aria-label="Profil certifié Premium"
    >
      <title>Profil certifié Premium</title>
    </BadgeCheck>
  );
}

export function SettingsButton({ onOpen, className = "" }: { onOpen: () => void; className?: string }) {
  return <button type="button" className={`icon-button soft ${className}`} onClick={onOpen} aria-label="Paramètres" title="Paramètres"><Settings size={22} /></button>;
}

export function PageHeader({ title, right, left }: { title: string; right?: ReactNode; left?: ReactNode }) {
  return (
    <header className="page-header">
      {left}
      <h1>{title}</h1>
      {right}
      <SettingsButton className="compact-settings" onOpen={() => window.dispatchEvent(new Event("noir-settings"))} />
    </header>
  );
}

export function Avatar({ src, name, size = 44, ring = false, className = "" }: {
  src: string; name: string; size?: number; ring?: boolean; className?: string;
}) {
  const [unavailable, setUnavailable] = useState("");
  return (
    <span aria-hidden="true" className={`avatar ${ring ? "ringed" : ""} ${className}`} style={{ width: size, height: size, fontSize: size * 0.39 }}>
      {src && src !== unavailable ? <Image src={src} alt="" unoptimized width={size} height={size} onError={() => setUnavailable(src)} /> :
        <span className="avatar-fallback">{name.trim().charAt(0).toUpperCase() || <UserRound size={size * .55} />}</span>}
    </span>
  );
}

export function Loading({ label = "Chargement" }: { label?: string }) {
  return <div className="loader" role="status"><LoaderCircle size={26} className="spinning" /><span className="sr-only">{label}</span></div>;
}

export function Empty({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return <section className="empty-state"><h2>{title}</h2>{children}{action}</section>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { href?: string };
export function BlackButton({ children, href, className = "", ...props }: ButtonProps) {
  const cls = `button primary full ${className}`;
  return href ? <Link href={href} className={cls}>{children}</Link> : <button className={cls} {...props}>{children}</button>;
}

export function Toast({ message }: { message: string | null }) {
  return message ? <div className="toast" role="status">{message}</div> : null;
}

export function Switch({ label, checked, onChange, disabled, icon, description }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; icon?: ReactNode; description?: string;
}) {
  return (
    <button className="option-row" type="button" role="switch" aria-label={label} aria-checked={checked}
      disabled={disabled} onClick={() => onChange(!checked)}>
      {icon}<span className="option-label">{label}{description && <small>{description}</small>}</span>
      <span aria-hidden className="toggle" />
    </button>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
