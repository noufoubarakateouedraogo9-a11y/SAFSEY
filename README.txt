PHOTOS DES 40 PROFILS
=====================

Déposez ici les portraits définitifs, puis lancez à la racine du projet :

    npm run photos

Structure attendue :

    photos-source/
      femmes/   01.jpg, 02.jpg, ... (jusqu'à 30 photos)
      hommes/   01.jpg, 02.jpg, ... (jusqu'à 10 photos)

Les fichiers sont pris dans l'ordre alphabétique et deviennent :

    femmes → public/profiles/f01.jpg ... f30.jpg
    hommes → public/profiles/m01.jpg ... m10.jpg

Formats acceptés : JPEG, PNG, WebP, AVIF.
Chaque image est recadrée en 720 × 960 (portrait), rotation EXIF corrigée,
JPEG qualité 88. Les emplacements non remplacés conservent leur portrait actuel.

Les 40 portraits actuellement installés sont fictifs et destinés à
l'application : ils ne représentent pas des personnes réelles. Ils ont été
attribués en respectant le genre et l'âge apparent de chaque profil.

Correspondance vérifiée (fichier → profil) :
  f01 Awa Traoré, 24 ans — Ouagadougou
  f02 Mariam Sawadogo, 27 ans — Ouagadougou
  f03 Fatoumata Ouédraogo, 22 ans — Koudougou
  f04 Aïcha Kaboré, 29 ans — Bobo-Dioulasso
  f05 Ramata Sanou, 26 ans — Bobo-Dioulasso
  f06 Kadiatou Diallo, 31 ans — Ouagadougou
  f07 Salimata Compaoré, 25 ans — Ouagadougou
  f08 Bintou Konaté, 23 ans — Banfora
  f09 Assétou Zongo, 28 ans — Ouagadougou
  f10 Habibou Nikiéma, 33 ans — Ouagadougou
  f11 Nafissatou Ilboudo, 21 ans — Ouagadougou
  f12 Safiatou Ouattara, 30 ans — Bobo-Dioulasso
  f13 Roukiatou Bationo, 24 ans — Ouagadougou
  f14 Aminata Coulibaly, 26 ans — Ouagadougou
  f15 Djénéba Koné, 27 ans — Bobo-Dioulasso
  f16 Korotimi Yé, 23 ans — Fada N'Gourma
  f17 Maïmouna Barry, 28 ans — Ouagadougou
  f18 Bibata Tapsoba, 25 ans — Koudougou
  f19 Zalissa Sawadogo, 27 ans — Kaya
  f20 Rasmata Nana, 22 ans — Ouagadougou
  f21 Tene Ouoba, 24 ans — Ziniaré
  f22 Clarisse Kafando, 32 ans — Ouagadougou
  f23 Lydie Bonkoungou, 29 ans — Ouagadougou
  f24 Josiane Zoungrana, 26 ans — Ouagadougou
  f25 Sonia Kambou, 24 ans — Bobo-Dioulasso
  f26 Nadège Some, 30 ans — Banfora
  f27 Esther Kinda, 27 ans — Ouagadougou
  f28 Alizèta Ouédraogo, 20 ans — Koudougou
  f29 Grâce Nikiéma, 25 ans — Ouagadougou
  f30 Fatimata Sagnon, 28 ans — Dédougou
  m01 Boukary Ouédraogo, 30 ans — Ouagadougou
  m02 Issouf Sawadogo, 27 ans — Ouagadougou
  m03 Ousmane Traoré, 33 ans — Bobo-Dioulasso
  m04 Adama Kaboré, 25 ans — Ouagadougou
  m05 Moussa Zongo, 29 ans — Koudougou
  m06 Yacouba Sanou, 31 ans — Bobo-Dioulasso
  m07 Souleymane Konaté, 26 ans — Ouagadougou
  m08 Abdoulaye Barry, 35 ans — Ouagadougou
  m09 Landry Kafando, 28 ans — Ouagadougou
  m10 Wendpanga Ouoba, 24 ans — Ziniaré
