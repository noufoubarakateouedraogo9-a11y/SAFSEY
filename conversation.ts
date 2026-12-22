/**
 * Rédaction des messages des profils de démonstration.
 *
 * Objectif : des phrases courtes, naturelles et progressives, qui réagissent au
 * message reçu puis posent une question simple. Aucun emoji à répétition, aucune
 * relance insistante, aucune formule d'assistant automatique.
 */
import type { SeedProfile, SeedStyle } from "./profiles";

const norm = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

type Intent =
  | "greeting" | "howareyou" | "work" | "city" | "food" | "music"
  | "sport" | "weekend" | "photo" | "thanks" | "compliment" | "short" | "other";

function detect(text: string): Intent {
  const t = norm(text);
  if (/\b(bonjour|bonsoir|salut|coucou|hello|hey)\b/.test(t)) return "greeting";
  if (/\b(ca va|comment vas|comment tu vas|tu vas bien|comment ca se passe)\b/.test(t)) return "howareyou";
  if (/\b(travail|boulot|bureau|boutique|salon|chantier|classe|etude|etudes|cours|patron|service)\b/.test(t)) return "work";
  if (/\b(ville|quartier|ouaga|bobo|koudougou|banfora|kaya|fada|ziniare|dedougou|habite|visite)\b/.test(t)) return "city";
  if (/\b(manger|mange|faim|resto|restau|maquis|cuisine|brochette|poulet|riz|plat)\b/.test(t)) return "food";
  if (/\b(musique|chanson|chanteur|artiste|playlist|r&b|afro|rap|gospel)\b/.test(t)) return "music";
  if (/\b(foot|football|sport|match|basket|course|salle|gym)\b/.test(t)) return "sport";
  if (/\b(week-end|weekend|sortir|sortie|dimanche|samedi|repos)\b/.test(t)) return "weekend";
  if (/\b(photo|photos|appareil|camera|portrait)\b/.test(t)) return "photo";
  if (/\b(merci|c est gentil|sympa de ta part)\b/.test(t)) return "thanks";
  if (/\b(belle|beau|jolie|mignonne|mignon|magnifique|charmante|charmant)\b/.test(t)) return "compliment";
  if (t.split(/\s+/).filter(Boolean).length <= 3) return "short";
  return "other";
}

/** Petites réactions, adaptées au ton du profil et au message reçu. */
const REACTIONS: Record<SeedStyle, Record<Intent, string[]>> = {
  warm: {
    greeting: ["Salut ! Ça me fait plaisir de te lire.", "Bonjour ! Tu tombes bien, j’avais envie de discuter."],
    howareyou: ["Ça va, la journée a été longue mais ça va.", "Ça va bien, merci. Un peu de fatigue, mais ça fait plaisir d’échanger."],
    work: ["Ton travail a l’air prenant.", "Ah, ça occupe bien la journée dis donc."],
    city: ["Ah, ce coin-là, je connais un peu.", "C’est un quartier que j’aime bien."],
    food: ["Tu m’as donné faim en parlant de ça.", "Oh, ça donne envie."],
    music: ["Bonne référence, je note.", "Je vais écouter ça, merci pour l’idée."],
    sport: ["Tu as de l’énergie à revendre.", "Ça fait du bien de bouger un peu."],
    weekend: ["J’aime bien les week-ends tranquilles aussi.", "Une petite sortie de temps en temps, ça fait du bien."],
    photo: ["J’aime bien les photos, surtout les naturelles.", "Les photos, c’est un bon souvenir."],
    thanks: ["Avec plaisir.", "C’est normal."],
    compliment: ["Tu vas me faire rougir.", "C’est gentil, merci."],
    short: ["D’accord.", "Je vois."],
    other: ["Merci pour ton message, ça me fait plaisir.", "Ça me fait sourire de te lire."],
  },
  calm: {
    greeting: ["Bonsoir, ça me fait plaisir de te lire.", "Salut. J’espère que tu vas bien."],
    howareyou: ["Ça va. La soirée est calme, ça fait du bien.", "Ça va, merci. Et la tienne, elle a été comment ?"],
    work: ["C’est un métier qui demande de la patience.", "Ça doit occuper pas mal de temps."],
    city: ["Je connais un peu, sans plus.", "C’est sympa comme coin."],
    food: ["Ça a l’air bon.", "Je note l’adresse."],
    music: ["J’écoute un peu de tout, surtout le soir.", "Merci, je vais jeter une oreille."],
    sport: ["C’est bien de garder le rythme.", "Je marche plus que je ne cours, honnêtement."],
    weekend: ["Le repos me va bien aussi.", "Un mélange des deux, c’est l’idéal."],
    photo: ["Je préfère les photos simples, sans pose.", "Les souvenir en photo, ça compte."],
    thanks: ["Je t’en prie.", "C’est normal."],
    compliment: ["Merci, c’est gentil.", "C’est aimable."],
    short: ["D’accord.", "Très bien."],
    other: ["Merci de partager ça.", "Je vois ce que tu veux dire."],
  },
  playful: {
    greeting: ["Salut ! Enfin quelqu’un de réveillé.", "Coucou ! J’allais fermer mon téléphone, tu arrives juste à temps."],
    howareyou: ["Ça va, je survis à ma journée.", "Ça va ! La fatigue, mais de bonne humeur."],
    work: ["Oh là là, ça ne rigole pas.", "Tu mérites une pause après ça."],
    city: ["Ah, le coin que je connais par cœur.", "Tu me fais visiter quand ?"],
    food: ["Tu viens de me donner faim, bravo.", "Okay, maintenant j’ai envie de manger."],
    music: ["Ajouté à ma playlist imaginaire.", "Il faut que j’écoute, je suis curieuse."],
    sport: ["Respect, moi je préfère le canapé.", "Tu me donnes envie de bouger, presque."],
    weekend: ["Sortir, mille fois sortir.", "Ça dépend de la compagnie, honnêtement."],
    photo: ["Je parie que tu fais de belles photos.", "Les photos, c’est mon péché mignon."],
    thanks: ["Mais de rien !", "C’est cadeau."],
    compliment: ["Continue, je t’écoute.", "Je vais finir par y croire."],
    short: ["Bon, je vais devoir te tirer les mots.", "Un mot à la fois, d’accord."],
    other: ["Ça me fait rire, merci.", "J’aime bien ta façon de raconter."],
  },
  direct: {
    greeting: ["Salut. Ça me fait plaisir de te lire.", "Bonsoir, ça va ?"],
    howareyou: ["Ça va. Journée chargée, mais ça va.", "Ça va bien. Et toi, honnêtement ?"],
    work: ["Tu bosses beaucoup alors.", "Ça laisse peu de temps libre, non ?"],
    city: ["Je connais ce quartier.", "Tu es là depuis longtemps ?"],
    food: ["Bon choix.", "Ça se mange bien, ça."],
    music: ["Je note.", "Pas mal du tout."],
    sport: ["Bien. Tu y vas souvent ?", "Ça entretient."],
    weekend: ["Les deux me vont.", "Je préfère sortir, mais je sais me reposer."],
    photo: ["Les photos, ça montre beaucoup de choses.", "J’aime bien les portraits naturels."],
    thanks: ["De rien.", "Normal."],
    compliment: ["Merci.", "C’est gentil."],
    short: ["D’accord.", "Ok."],
    other: ["Je vois.", "Ça se tient."],
  },
};

/** Questions posées progressivement, une seule par message. */
const QUESTIONS = [
  "Tu es de quel quartier ?",
  "Tu fais quoi comme travail ?",
  "Tu es plutôt sorties le week-end ou tranquille à la maison ?",
  "Tu écoutes quoi comme musique en ce moment ?",
  "Tu es plutôt café ou thé ?",
  "Tu as des frères et sœurs ?",
  "Qu’est-ce qui te fait rire facilement ?",
  "Tu cuisines un peu ?",
  "Tu fais du sport dans la semaine ?",
  "C’était quoi le meilleur moment de ta journée ?",
  "Tu as des projets pour les prochaines semaines ?",
  "Qu’est-ce que tu aimes faire pour te détendre ?",
];

const pick = <T,>(list: T[], seed: number) => list[seed % list.length];

export function openerMessage(seed: SeedProfile) {
  return seed.opener;
}

/**
 * Réponse du profil. `turn` = nombre de messages déjà envoyés par ce profil,
 * ce qui évite de reposer toujours la même question.
 */
export function replyMessage(seed: SeedProfile, userText: string, turn: number, asked: number[] = []) {
  const intent = detect(userText);
  const reactions = REACTIONS[seed.style][intent];
  const reaction = pick(reactions, turn + seed.name.length);

  const parts = [reaction];

  // Un détail personnel, seulement quand il est cohérent avec le message.
  if (intent === "work" && turn > 0) {
    parts.push(`Moi c’est ${seed.job.toLowerCase()}, ça occupe bien.`);
  } else if (intent === "city" && turn > 0) {
    parts.push(`Je suis à ${seed.quartier}, à ${seed.city}.`);
  } else if (intent === "food" && turn > 0) {
    parts.push(pick([`Je cuisine pas mal, surtout le week-end.`, `Les brochettes du soir, c’est mon péché mignon.`], turn));
  } else if (intent === "weekend" && turn > 0) {
    parts.push(pick([`Le dimanche, c’est souvent famille.`, `Selon les semaines, je bouge ou je me repose.`], turn));
  }

  // Une question, jamais deux, jamais déjà posée.
  const start = Math.abs(turn + seed.id) % QUESTIONS.length;
  let index = -1;
  for (let step = 0; step < QUESTIONS.length; step++) {
    const candidate = (start + step) % QUESTIONS.length;
    if (!asked.includes(candidate)) { index = candidate; break; }
  }
  if (index >= 0) parts.push(QUESTIONS[index]);

  return { body: parts.join(" "), question: index };
}
