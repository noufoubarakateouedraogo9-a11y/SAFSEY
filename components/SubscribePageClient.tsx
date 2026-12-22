"use client";

import { useApp } from "@/components/AppProvider";
import { Loading, PageHeader } from "@/components/ui";
import { SubscribePanel } from "@/components/SubscribeDialog";
import { DEPOSIT_BENEFICIARY, DEPOSIT_NUMBER, TIER_PRICES, type PlanTier } from "@/lib/plan";
import { ZONE_INFO, ZONE_ORDER, convertFromXof, formatMoney } from "@/lib/countries";

const GENDERS: { key: "male" | "female"; label: string }[] = [
  { key: "male", label: "homme" },
  { key: "female", label: "femme" },
];

function zonePrice(zone: (typeof ZONE_ORDER)[number], gender: "male" | "female", tier: PlanTier) {
  const currency = ZONE_INFO[zone].currency;
  return formatMoney(convertFromXof(TIER_PRICES[tier][gender], currency), currency);
}

export default function SubscribePageClient() {
  const { me, status, loading, openAuth, openSubscribe } = useApp();
  const restricted = status === "banned" || status === "restricted";
  return (
    <div className="page subscribe-page">
      <PageHeader title="Abonnement" />
      {loading ? <Loading /> : !me ? (
        <div className="form-stack">
          <h2>Standard ou Premium, choisissez votre formule</h2>
          <p className="subtext">Après l’inscription, parcourez librement les profils pendant votre journée de découverte. Pour liker, écrire, ajouter en ami et partager, activez un abonnement Standard ou Premium. Les tarifs sont convertis automatiquement dans la devise de votre pays.</p>
          <div className="info-box"><strong>Tarifs mensuels par zone</strong>
            {ZONE_ORDER.map((zone) => (
              <p key={zone}>
                <strong>{ZONE_INFO[zone].label}</strong><br />
                Standard : {zonePrice(zone, "male", "standard")} (homme) · {zonePrice(zone, "female", "standard")} (femme)<br />
                Premium : {zonePrice(zone, "male", "premium")} (homme) · {zonePrice(zone, "female", "premium")} (femme)
              </p>
            ))}
            <p>30 jours payés + 3 jours offerts à chaque paiement validé.</p>
          </div>
          <p className="subtext">Moyens de paiement : Orange Money et Wave en zone UEMOA / CEMAC (option Mobile Money local pour les autres opérateurs) ; Orange Money et Mobile Money local en Guinée. Déposez au numéro {DEPOSIT_NUMBER} au nom de {DEPOSIT_BENEFICIARY}, puis envoyez uniquement une capture d’écran du message de paiement. L’analyse est automatique (bénéficiaire, numéro, montant converti, devise, date récente, référence et capture uniques). Connectez-vous avant d’envoyer votre justificatif.</p>
          <p className="subtext">Premium ajoute le badge bleu officiel, les messages éphémères (24 h à 90 jours), les visiteurs du profil, les j’aime reçus et qui a liké, les partages, le boost 24 h, les messages prioritaires avec accusés « Vu », les brise-glaces rapides, le mode discret et la visibilité de ce que recherchent les autres membres (Relation sérieuse, Mariage, Pour une nuit, Amitié).</p>
          <button className="button primary" onClick={() => openAuth()}>S’inscrire</button>
          <button className="link-text" onClick={() => openAuth("login")}>Se connecter</button>
        </div>
      ) : restricted ? (
        <div className="empty-state"><p>Les paiements sont indisponibles pour ce compte.</p><button className="button primary" onClick={openSubscribe}>Voir la restriction</button></div>
      ) : <SubscribePanel key={me.id} />}
    </div>
  );
}
