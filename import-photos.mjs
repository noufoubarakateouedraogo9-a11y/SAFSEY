/**
 * Import des portraits fournis par le propriétaire du site.
 *
 * Usage :
 *   npm run photos -- --from=photos-source
 *   npm run photos -- --from="C:/Users/moi/Photos"
 *
 * Le dossier source contient deux sous-dossiers :
 *   femmes/  → jusqu'à 30 photos (f01.jpg … f30.jpg)
 *   hommes/  → jusqu'à 10 photos (m01.jpg … m10.jpg)
 *
 * Les fichiers sont pris dans l'ordre alphabétique (01, 02, …) et recadrés en
 * 720 × 960 (JPEG qualité 88) dans public/profiles. Les noms de fichiers
 * existants (f01.jpg, m01.jpg…) sont acceptés tels quels.
 *
 * Aucune photo n'est envoyée sur le réseau : tout reste dans le dossier du
 * projet, servi par Next.js. Les visuels actuels (monogrammes) sont des
 * provisoires, remplacés un à un par ce script.
 */
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const WIDTH = 720;
const HEIGHT = 960;
const QUALITY = 88;
const IMAGE = /\.(jpe?g|png|webp|avif)$/i;

const arg = process.argv.slice(2).find((value) => value.startsWith("--from="));
const source = path.resolve(process.cwd(), arg ? arg.slice("--from=".length) : "photos-source");
const target = path.resolve(process.cwd(), "public", "profiles");

const isDir = async (value) => {
  try { return (await stat(value)).isDirectory(); } catch { return false; }
};
const imagesIn = async (dir) => {
  try {
    return (await readdir(dir))
      .filter((name) => IMAGE.test(name))
      .sort((a, b) => a.localeCompare(b, "fr", { numeric: true }))
      .map((name) => path.join(dir, name));
  } catch { return []; }
};

if (!(await isDir(source))) {
  console.error(`Dossier introuvable : ${source}`);
  console.error("Créez photos-source/femmes et photos-source/hommes, puis relancez.");
  process.exit(1);
}

const folders = {
  female: ["femmes", "female"].map((name) => path.join(source, name)),
  male: ["hommes", "male"].map((name) => path.join(source, name)),
};

async function collect(kind, expected, prefix) {
  const candidates = folders[kind];
  for (const dir of candidates) {
    if (await isDir(dir)) {
      const files = await imagesIn(dir);
      return files.slice(0, expected).map((file, index) => ({
        slot: `${prefix}${String(index + 1).padStart(2, "0")}`,
        file,
      }));
    }
  }
  // Repli : fichiers déjà nommés f01.jpg / m01.jpg à la racine du dossier.
  const named = [];
  const all = await readdir(source);
  for (const name of all) {
    const match = name.match(new RegExp(`^${prefix}(\\d{2})\\.(jpe?g|png|webp|avif)$`, "i"));
    if (match) {
      const index = Number(match[1]);
      if (index >= 1 && index <= expected) named.push({ slot: `${prefix}${String(index).padStart(2, "0")}`, file: path.join(source, name) });
    }
  }
  return named.sort((a, b) => a.slot.localeCompare(b.slot, "fr", { numeric: true }));
}

const plan = [
  ...(await collect("female", 30, "f")),
  ...(await collect("male", 10, "m")),
];

if (!plan.length) {
  console.error("Aucune photo trouvée. Attendu : photos-source/femmes/*.jpg et photos-source/hommes/*.jpg");
  process.exit(1);
}

await mkdir(target, { recursive: true });

let done = 0;
for (const item of plan) {
  const out = path.join(target, `${item.slot}.jpg`);
  try {
    await sharp(item.file)
      .rotate()
      .resize(WIDTH, HEIGHT, { fit: "cover", position: "attention" })
      .jpeg({ quality: QUALITY, mozjpeg: true })
      .toFile(out);
    done++;
    console.log(`${item.slot}.jpg  ←  ${path.basename(item.file)}`);
  } catch (error) {
    console.error(`${item.slot}.jpg  ✗  ${path.basename(item.file)} : ${error.message}`);
  }
}

const missing = [];
for (let i = 1; i <= 30; i++) if (!plan.some((item) => item.slot === `f${String(i).padStart(2, "0")}`)) missing.push(`f${String(i).padStart(2, "0")}`);
for (let i = 1; i <= 10; i++) if (!plan.some((item) => item.slot === `m${String(i).padStart(2, "0")}`)) missing.push(`m${String(i).padStart(2, "0")}`);

console.log(`\n${done} portrait(s) importé(s) dans public/profiles.`);
if (missing.length) {
  console.log(`Emplacements encore en attente (${missing.length}) : ${missing.join(", ")}`);
  console.log("Les visuels provisoires correspondants restent affichés en attendant.");
}
if (plan.length < 40) console.log("Pour un catalogue complet : 30 femmes et 10 hommes.");
