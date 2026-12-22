/**
 * Catalogue local de profils de démonstration.
 *
 * Ces personnes sont fictives. Leurs portraits sont des images générées,
 * stockées dans public/profiles et servies par l'application elle-même :
 * aucun appel réseau, aucun profil distant.
 *
 * Règle de ciblage : un profil ne contacte que les membres du genre opposé.
 * Un nouvel inscrit ne reçoit au maximum deux profils « mobilisés », les autres
 * restent en réserve pour les inscriptions suivantes (voir localStore.ts).
 */
import type { Gender, LookingFor } from "@/lib/types";

export type SeedStyle = "warm" | "calm" | "playful" | "direct";

export type SeedProfile = {
  /** Identifiants négatifs : jamais confondus avec le profil local du membre (id 1). */
  id: number;
  name: string;
  age: number;
  gender: Gender;
  city: string;
  quartier: string;
  job: string;
  bio: string;
  interests: string[];
  /** Chemin public, servi par Next.js. */
  photo: string;
  style: SeedStyle;
  /** Premier message, envoyé une heure après l'inscription du membre. */
  opener: string;
  /** Profil certifié Premium : badge bleu et mise en avant. */
  premium?: boolean;
  /** Ce que recherche ce profil (visible uniquement par les membres Premium actifs). */
  lookingFor?: LookingFor;
};

/** Profils du catalogue certifiés Premium (badge bleu). */
const PREMIUM_SEEDS = new Set([-101, -104, -107, -110, -113, -116, -119, -122, -125, -128, -201, -204, -207, -210]);

export const SEED_PROFILES: SeedProfile[] = [
  {
    id: -101, name: "Awa Traoré", age: 24, gender: "female", city: "Ouagadougou", quartier: "Dassasgho",
    job: "Coiffeuse", bio: "Je passe mes journées entre les tresses et la musique du salon. Le dimanche, c’est famille et bissap bien frais.",
    interests: ["tresses", "musique", "famille"], photo: "/profiles/f01.jpg", style: "warm",
    opener: "Bonsoir ! Je m’appelle Awa, je suis coiffeuse à Dassasgho. J’espère que je ne te dérange pas — comment s’est passée ta journée ?",
  },
  {
    id: -102, name: "Mariam Sawadogo", age: 27, gender: "female", city: "Ouagadougou", quartier: "Tanghin",
    job: "Infirmière", bio: "Infirmière au CHU. Je cours au Bangr-Weogo quand j’ai le temps, et je cuisine beaucoup trop de riz gras.",
    interests: ["course", "cuisine", "séries"], photo: "/profiles/f02.jpg", style: "calm",
    opener: "Bonsoir ! Je viens de finir ma garde, je suis un peu fatiguée mais contente d’écrire à quelqu’un. Ta journée s’est bien passée ?",
  },
  {
    id: -103, name: "Fatoumata Ouédraogo", age: 22, gender: "female", city: "Koudougou", quartier: "Centre",
    job: "Étudiante en droit", bio: "Deuxième année de droit. Je défends mes amis devant le jury du dimanche, et je perds souvent.",
    interests: ["droit", "lecture", "débats"], photo: "/profiles/f03.jpg", style: "playful",
    opener: "Hello ! Petite pause entre deux révisions, je me suis dit que j’allais écrire à quelqu’un. Tu fais quoi dans la vie ?",
  },
  {
    id: -104, name: "Aïcha Kaboré", age: 29, gender: "female", city: "Bobo-Dioulasso", quartier: "Accart-Ville",
    job: "Comptable", bio: "Comptable dans une PME. J’aime les chiffres qui tombent juste, le r&b et les brochettes du soir.",
    interests: ["r&b", "cuisine", "voyages"], photo: "/profiles/f04.jpg", style: "warm",
    opener: "Bonsoir ! Je m’appelle Aïcha, je suis à Bobo. J’espère que ta journée n’a pas été trop longue. Tu es d’où toi ?",
  },
  {
    id: -105, name: "Ramata Sanou", age: 26, gender: "female", city: "Bobo-Dioulasso", quartier: "Dafra",
    job: "Styliste-couturière", bio: "Je couds des tenues en wax dans mon petit atelier. Mon rêve : habiller un défilé entier un jour.",
    interests: ["wax", "mode", "dessin"], photo: "/profiles/f05.jpg", style: "direct",
    opener: "Salut, c’est Ramata. Je couds toute la journée alors le soir j’aime bien parler un peu. Tu aimes les belles tenues ?",
  },
  {
    id: -106, name: "Kadiatou Diallo", age: 31, gender: "female", city: "Ouagadougou", quartier: "Ouaga 2000",
    job: "Chargée de clientèle", bio: "Je travaille dans une banque. Le week-end, c’est marche au parc et discussions sans fin chez une amie.",
    interests: ["marche", "lecture", "amies"], photo: "/profiles/f06.jpg", style: "calm",
    opener: "Bonsoir ! Une collègue m’a dit que je devais arrêter de ne parler qu’aux dossiers, alors me voilà. Comment vas-tu ?",
  },
  {
    id: -107, name: "Salimata Compaoré", age: 25, gender: "female", city: "Ouagadougou", quartier: "Gounghin",
    job: "Commerçante", bio: "Je vends des tissus et des sacs au marché de Gounghin. Je négocie mieux que je ne danse, c’est dire.",
    interests: ["tissus", "danse", "marché"], photo: "/profiles/f07.jpg", style: "playful",
    opener: "Coucou ! Je ferme mon étal, les pieds fatigués mais le moral là. Tu as passé une bonne journée ?",
  },
  {
    id: -108, name: "Bintou Konaté", age: 23, gender: "female", city: "Banfora", quartier: "Secteur 4",
    job: "Étudiante en agronomie", bio: "Agronomie à Banfora. Je passe mon temps libre au lac de Tengrela, entre les oiseaux et les photos.",
    interests: ["nature", "photos", "randonnée"], photo: "/profiles/f08.jpg", style: "warm",
    opener: "Salut ! Je rentre de la cascade, j’ai les jambes en compote. Et toi, tu as fait quelque chose de beau aujourd’hui ?",
  },
  {
    id: -109, name: "Assétou Zongo", age: 28, gender: "female", city: "Ouagadougou", quartier: "Pissy",
    job: "Sage-femme", bio: "Sage-femme. J’ai vu naître beaucoup de bébés cette année, et je garde le sourire, promis.",
    interests: ["santé", "séries", "cuisine"], photo: "/profiles/f09.jpg", style: "calm",
    opener: "Bonsoir, je m’appelle Assétou. Journée chargée à la maternité. Et toi, tu as eu une journée tranquille ?",
  },
  {
    id: -110, name: "Habibou Nikiéma", age: 33, gender: "female", city: "Ouagadougou", quartier: "Wemtenga",
    job: "Restauratrice", bio: "Je tiens un petit maquis à Wemtenga. Si tu passes, je te conseille le poulet braisé, c’est ma signature.",
    interests: ["cuisine", "maquis", "musique"], photo: "/profiles/f10.jpg", style: "direct",
    opener: "Bonsoir ! Habibou. Le service vient de finir au maquis, je souffle enfin. Tu manges où toi d’habitude ?",
  },
  {
    id: -111, name: "Nafissatou Ilboudo", age: 21, gender: "female", city: "Ouagadougou", quartier: "Karpala",
    job: "Étudiante en médecine", bio: "Deuxième année de médecine. Je dors peu, je lis beaucoup, et je ris pour rien.",
    interests: ["médecine", "lecture", "rires"], photo: "/profiles/f11.jpg", style: "playful",
    opener: "Hello ! Je révise depuis ce matin, mon cerveau demande une pause. Raconte-moi un truc de ta journée ?",
  },
  {
    id: -112, name: "Safiatou Ouattara", age: 30, gender: "female", city: "Bobo-Dioulasso", quartier: "Colma",
    job: "Opticienne", bio: "Opticienne. J’aime voir les gens repartir avec le sourire quand ils lisent enfin net.",
    interests: ["optique", "lecture", "marche"], photo: "/profiles/f12.jpg", style: "warm",
    opener: "Bonsoir ! Je m’appelle Safiatou, je suis à Bobo. J’espère que tu vas bien. Tu es de la ville ou d’ailleurs ?",
  },
  {
    id: -113, name: "Roukiatou Bationo", age: 24, gender: "female", city: "Ouagadougou", quartier: "Zone du Bois",
    job: "Développeuse web", bio: "Je code des sites le jour et je cherche le meilleur café de Ouaga le soir. Mission difficile.",
    interests: ["code", "café", "cinéma"], photo: "/profiles/f13.jpg", style: "playful",
    opener: "Salut ! Roukiatou. Je viens de fermer mon ordinateur, les yeux un peu fatigués. Tu es plutôt matin ou soir ?",
  },
  {
    id: -114, name: "Aminata Coulibaly", age: 26, gender: "female", city: "Ouagadougou", quartier: "Cissin",
    job: "Institutrice", bio: "Maîtresse d’école à Cissin. Soixante-deux élèves, beaucoup de bruit, et un vrai bonheur.",
    interests: ["école", "enfants", "musique"], photo: "/profiles/f14.jpg", style: "warm",
    opener: "Bonsoir ! Journée avec les enfants, je suis lessivée mais de bonne humeur. Et toi, ta journée ?",
  },
  {
    id: -115, name: "Djénéba Koné", age: 27, gender: "female", city: "Bobo-Dioulasso", quartier: "Sarfalao",
    job: "Esthéticienne", bio: "Je prends soin des autres toute la journée. Le soir, c’est masque, série et silence.",
    interests: ["beauté", "séries", "voyages"], photo: "/profiles/f15.jpg", style: "calm",
    opener: "Coucou, c’est Djénéba. Je viens de fermer l’institut. Tu as passé une bonne journée ?",
  },
  {
    id: -116, name: "Korotimi Yé", age: 23, gender: "female", city: "Fada N’Gourma", quartier: "Centre",
    job: "Étudiante en communication", bio: "Communication à Fada. Je collectionne les podcasts et les histoires des gens.",
    interests: ["podcasts", "écriture", "voyages"], photo: "/profiles/f16.jpg", style: "playful",
    opener: "Salut ! Je viens d’écouter un podcast trop bien, ça m’a donné envie de discuter. Tu écoutes quoi toi ?",
  },
  {
    id: -117, name: "Maïmouna Barry", age: 28, gender: "female", city: "Ouagadougou", quartier: "Somgandé",
    job: "Agent commercial", bio: "Je vends des assurances, mais je promets de ne pas te vendre un contrat.",
    interests: ["voyages", "cuisine", "danse"], photo: "/profiles/f17.jpg", style: "direct",
    opener: "Bonsoir ! Maïmouna. Grosse journée de route, je suis rentrée épuisée. Tu as fait quoi de beau aujourd’hui ?",
  },
  {
    id: -118, name: "Bibata Tapsoba", age: 25, gender: "female", city: "Koudougou", quartier: "Secteur 6",
    job: "Vendeuse en cosmétiques", bio: "Boutique de cosmétiques à Koudougou. Je teste tout avant de vendre, c’est mon côté sérieux.",
    interests: ["beauté", "mode", "photos"], photo: "/profiles/f18.jpg", style: "warm",
    opener: "Coucou ! Je range la boutique, il est déjà tard. J’espère que ta journée s’est bien passée ?",
  },
  {
    id: -119, name: "Zalissa Sawadogo", age: 27, gender: "female", city: "Kaya", quartier: "Secteur 3",
    job: "Aide-soignante", bio: "Aide-soignante à Kaya. Douce avec les patients, un peu moins avec mon petit frère.",
    interests: ["santé", "musique", "famille"], photo: "/profiles/f19.jpg", style: "calm",
    opener: "Bonsoir, Zalissa. Je sors du centre de santé. Une journée longue mais utile. Et toi ?",
  },
  {
    id: -120, name: "Rasmata Nana", age: 22, gender: "female", city: "Ouagadougou", quartier: "Bissighin",
    job: "Étudiante en comptabilité", bio: "Comptabilité à l’université. Je compte tout, même les moutons dans la cour.",
    interests: ["comptabilité", "séries", "amies"], photo: "/profiles/f20.jpg", style: "playful",
    opener: "Hello ! Je viens de finir un exercice qui m’a pris deux heures. Il faut que je parle d’autre chose. Tu fais quoi toi ?",
  },
  {
    id: -121, name: "Tene Ouoba", age: 24, gender: "female", city: "Ziniaré", quartier: "Centre",
    job: "Transformatrice de karité", bio: "Je transforme le karité en beurre et en savon avec ma mère. On commence à bien vendre.",
    interests: ["karité", "entrepreneuriat", "famille"], photo: "/profiles/f21.jpg", style: "direct",
    opener: "Bonsoir ! Tene. Je viens de livrer une commande à Ouaga, je suis sur la route du retour. Tu connais Ziniaré ?",
  },
  {
    id: -122, name: "Clarisse Kafando", age: 32, gender: "female", city: "Ouagadougou", quartier: "Gounghin",
    job: "Avocate", bio: "Avocate junior. Je plaide pour mes clients et je plaide aussi pour qu’on mange ensemble.",
    interests: ["droit", "restaurants", "lecture"], photo: "/profiles/f22.jpg", style: "calm",
    opener: "Bonsoir, Clarisse. Je sors du tribunal, je respire enfin. Comment s’est passée ta journée ?",
  },
  {
    id: -123, name: "Lydie Bonkoungou", age: 29, gender: "female", city: "Ouagadougou", quartier: "Saaba",
    job: "Assistante RH", bio: "RH dans une société à Saaba. J’écoute les gens toute la journée, alors le soir j’aime aussi qu’on m’écoute.",
    interests: ["musique", "lecture", "voyages"], photo: "/profiles/f23.jpg", style: "warm",
    opener: "Bonsoir ! Lydie. Je rentre du bureau, la route était longue. Tu es de quel côté de la ville ?",
  },
  {
    id: -124, name: "Josiane Zoungrana", age: 26, gender: "female", city: "Ouagadougou", quartier: "Wemtenga",
    job: "Photographe", bio: "Je photographie des mariages et des portraits. Mon téléphone est plein de visages, jamais assez de place.",
    interests: ["photo", "musique", "voyages"], photo: "/profiles/f24.jpg", style: "playful",
    opener: "Salut ! Je viens de trier six cents photos d’un mariage, mes yeux disent stop. Tu aimes te faire photographier ?",
  },
  {
    id: -125, name: "Sonia Kambou", age: 24, gender: "female", city: "Bobo-Dioulasso", quartier: "Bolomakoté",
    job: "Étudiante en tourisme", bio: "Tourisme à Bobo. Je connais les meilleures brochettes et les plus beaux coins pour les photos.",
    interests: ["voyages", "brochettes", "photos"], photo: "/profiles/f25.jpg", style: "warm",
    opener: "Coucou ! Je rentre d’une visite guidée, les jambes lourdes. Tu as déjà visité Bobo ?",
  },
  {
    id: -126, name: "Nadège Some", age: 30, gender: "female", city: "Banfora", quartier: "Secteur 2",
    job: "Gérante de boutique", bio: "Je gère une petite boutique de vêtements. J’aime voir les clients repartir contents, ça me fait la journée.",
    interests: ["mode", "cuisine", "famille"], photo: "/profiles/f26.jpg", style: "calm",
    opener: "Bonsoir ! Nadège, de Banfora. La boutique vient de fermer. Et toi, comment s’est passée ta journée ?",
  },
  {
    id: -127, name: "Esther Kinda", age: 27, gender: "female", city: "Ouagadougou", quartier: "Zogona",
    job: "Secrétaire médicale", bio: "Secrétaire dans un cabinet. Je connais tous les patients par leur prénom et leur humour.",
    interests: ["santé", "lecture", "rires"], photo: "/profiles/f27.jpg", style: "warm",
    opener: "Bonsoir ! Je range les dossiers du jour, la journée a filé. Tu as passé une bonne journée ?",
  },
  {
    id: -128, name: "Alizèta Ouédraogo", age: 20, gender: "female", city: "Koudougou", quartier: "Secteur 9",
    job: "Étudiante en anglais", bio: "J’apprends l’anglais et je le parle à mon chat. Il progresse mieux que moi.",
    interests: ["anglais", "séries", "musique"], photo: "/profiles/f28.jpg", style: "playful",
    opener: "Hello ! Alizèta. Je sors de cours, la tête pleine de verbes irréguliers. Tu parles anglais toi ?",
  },
  {
    id: -129, name: "Grâce Nikiéma", age: 25, gender: "female", city: "Ouagadougou", quartier: "Dassasgho",
    job: "Aide-comptable", bio: "Aide-comptable dans une ONG. J’aime les week-ends, les jus de gingembre et les gens qui rient fort.",
    interests: ["cuisine", "danse", "amies"], photo: "/profiles/f29.jpg", style: "warm",
    opener: "Coucou ! Je viens de rentrer, les chaussures déjà jetées. Ta journée s’est bien passée ?",
  },
  {
    id: -130, name: "Fatimata Sagnon", age: 28, gender: "female", city: "Dédougou", quartier: "Centre",
    job: "Pharmacienne", bio: "Pharmacienne à Dédougou. Je conseille, j’écoute, et je rentre dormir tôt quand je peux.",
    interests: ["santé", "lecture", "marche"], photo: "/profiles/f30.jpg", style: "calm",
    opener: "Bonsoir, Fatimata. Journée de permanence, je suis un peu fatiguée mais contente de discuter. Et toi ?",
  },
  {
    id: -201, name: "Boukary Ouédraogo", age: 30, gender: "male", city: "Ouagadougou", quartier: "Karpala",
    job: "Technicien frigoriste", bio: "Je répare les frigos et les climatiseurs. Le week-end, foot au quartier et grillades entre amis.",
    interests: ["foot", "bricolage", "musique"], photo: "/profiles/m01.jpg", style: "warm",
    opener: "Bonsoir ! Boukary. Je rentre d’une intervention, il fait encore chaud. Ta journée s’est bien passée ?",
  },
  {
    id: -202, name: "Issouf Sawadogo", age: 27, gender: "male", city: "Ouagadougou", quartier: "Tanghin",
    job: "Professeur de maths", bio: "Prof de maths dans un lycée. J’explique les dérivées toute la journée, et le soir je réexplique à mon petit frère.",
    interests: ["maths", "basket", "lecture"], photo: "/profiles/m02.jpg", style: "calm",
    opener: "Bonsoir, Issouf. Je viens de corriger un paquet de copies. Raconte-moi, ta journée ?",
  },
  {
    id: -203, name: "Ousmane Traoré", age: 33, gender: "male", city: "Bobo-Dioulasso", quartier: "Accart-Ville",
    job: "Commerçant", bio: "Je vends des pièces détachées à Bobo. J’aime négocier, rigoler, et manger chez les autres.",
    interests: ["business", "cuisine", "voyages"], photo: "/profiles/m03.jpg", style: "direct",
    opener: "Bonsoir ! Ousmane, de Bobo. Je ferme la boutique. J’espère que ta journée n’a pas été trop dure. Tu es de Bobo ?",
  },
  {
    id: -204, name: "Adama Kaboré", age: 25, gender: "male", city: "Ouagadougou", quartier: "Gounghin",
    job: "Chauffeur", bio: "Je conduis toute la journée dans Ouaga. Je connais les raccourcis et les meilleurs beignets.",
    interests: ["voitures", "musique", "beignets"], photo: "/profiles/m04.jpg", style: "playful",
    opener: "Salut ! Adama. Je viens de déposer mon dernier client. La ville était bien chargée aujourd’hui. Tu as bougé toi ?",
  },
  {
    id: -205, name: "Moussa Zongo", age: 29, gender: "male", city: "Koudougou", quartier: "Secteur 5",
    job: "Ingénieur BTP", bio: "Je travaille sur des chantiers à Koudougou. Casque jaune le jour, maillot de foot le soir.",
    interests: ["construction", "foot", "voyages"], photo: "/profiles/m05.jpg", style: "calm",
    opener: "Bonsoir, Moussa. Journée sur le chantier, poussière et soleil. Et toi, ta journée ?",
  },
  {
    id: -206, name: "Yacouba Sanou", age: 31, gender: "male", city: "Bobo-Dioulasso", quartier: "Dafra",
    job: "Cuisinier", bio: "Cuisinier dans un restaurant à Bobo. Je goûte tout, c’est mon travail et mon plaisir.",
    interests: ["cuisine", "musique", "restaurants"], photo: "/profiles/m06.jpg", style: "warm",
    opener: "Bonsoir ! Yacouba. Je sors de la cuisine, les pieds fatigués mais content. Tu aimes manger quoi toi ?",
  },
  {
    id: -207, name: "Souleymane Konaté", age: 26, gender: "male", city: "Ouagadougou", quartier: "Ouaga 2000",
    job: "Comptable", bio: "Comptable dans une ONG. Je fais des tableaux toute la journée, mais je promets de ne pas t’ennuyer avec ça.",
    interests: ["chiffres", "basket", "séries"], photo: "/profiles/m07.jpg", style: "playful",
    opener: "Salut ! Souleymane. Je viens de fermer mes tableaux, il est temps de parler à quelqu’un de vrai. Comment tu vas ?",
  },
  {
    id: -208, name: "Abdoulaye Barry", age: 35, gender: "male", city: "Ouagadougou", quartier: "Pissy",
    job: "Pharmacien", bio: "Pharmacien à Pissy. Je conseille du matin au soir, et le dimanche je me repose vraiment.",
    interests: ["santé", "lecture", "famille"], photo: "/profiles/m08.jpg", style: "calm",
    opener: "Bonsoir, Abdoulaye. Je ferme la pharmacie. J’espère que tu as passé une bonne journée ?",
  },
  {
    id: -209, name: "Landry Kafando", age: 28, gender: "male", city: "Ouagadougou", quartier: "Zogona",
    job: "Vidéaste", bio: "Je filme des mariages et des clips. J’aime raconter les histoires des gens avec une caméra.",
    interests: ["vidéo", "musique", "voyages"], photo: "/profiles/m09.jpg", style: "playful",
    opener: "Bonsoir ! Landry. Je viens de finir un montage, les yeux brûlent un peu. Tu fais quoi toi comme travail ?",
  },
  {
    id: -210, name: "Wendpanga Ouoba", age: 24, gender: "male", city: "Ziniaré", quartier: "Centre",
    job: "Étudiant en agronomie", bio: "Agronomie à Ziniaré. Je passe mes week-ends dans les champs de mon oncle, à apprendre.",
    interests: ["agriculture", "foot", "nature"], photo: "/profiles/m10.jpg", style: "warm",
    opener: "Salut ! Wendpanga. Je rentre du champ, les mains encore sales. J’espère que ta journée s’est bien passée ?",
  },
];

/** Répartition déterministe des intentions parmi les 40 profils (inclut « Pour une nuit »). */
const LOOKING_FOR_SEEDS: LookingFor[] = ["serious", "marriage", "serious", "friendship", "night", "serious", "marriage", "friendship", "serious", "friendship"];

for (const [index, profile] of SEED_PROFILES.entries()) {
  profile.premium = PREMIUM_SEEDS.has(profile.id);
  profile.lookingFor = LOOKING_FOR_SEEDS[index % LOOKING_FOR_SEEDS.length];
}

export const seedLookingFor = (seed: SeedProfile): LookingFor => seed.lookingFor ?? "serious";

export const SEED_BY_ID = new Map(SEED_PROFILES.map((profile) => [profile.id, profile]));

export function seedsFor(gender: Gender) {
  return SEED_PROFILES.filter((profile) => profile.gender === gender);
}

export function oppositeGender(gender: string): Gender {
  return gender === "male" ? "female" : "male";
}
