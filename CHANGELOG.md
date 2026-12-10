# Journal des versions

## 0.10.0 — 2026-12-10

- Mes apps, Hey Tesla : le jeton Cloudflare (`CLOUDFLARE_API_TOKEN`, secret) et
  l'identifiant du compte (`CLOUDFLARE_ACCOUNT_ID`, variable) partent aussi sur
  le dépôt `hey-tesla`, depuis le dossier Commun du coffre, pour que sa CI
  déploie le Worker à chaque fusion (comme HeyWatchlist).

## 0.9.0 — 2026-12-05

- Mes apps, HeyPlex : les six valeurs du coffre (adresse du serveur, clé
  d'API, clé de signature Android et ses mots de passe, alias) partent aussi
  en secrets GitHub du dépôt privé `hey-plex`, sous les mêmes noms (la clé en
  `API_KEY`), pour l'APK signée de sa CI. La clé d'API n'est toujours jamais
  créée ni remplacée quand le Worker en a une.
- Une app sans clé Android créée par le kit (HeyPlex) ne lance plus keytool
  quand GitHub est branché.

## 0.8.0 — 2026-12-05

- Mes apps : HeyPlex, troisième app prise en charge (Worker `heyplex-api`, aucun
  secret sur GitHub). La clé d'API, rangée dans le coffre sous `HEYPLEX_API_KEY`
  (dossier HeyPlex), part au Worker en secret `API_KEY`. Le kit la crée si elle
  manque (64 caractères hexadécimaux, rangée dans le coffre avant l'envoi), le
  bouton « Afficher » la montre pour les builds locaux, elle n'est jamais
  remplacée une fois en place (l'APK installée ne l'accepterait plus) et jamais
  envoyée si le Worker la refuserait (moins de 32 caractères, espace, fin de
  ligne ou caractère non ASCII). « En place » veut seulement dire présente des
  deux côtés : Cloudflare ne renvoie pas les secrets, le kit ne peut pas
  comparer la clé du coffre à celle du Worker.
- Valeurs gardées dans le coffre seulement, sans rien envoyer :
  `HEYPLEX_API_URL` (https seulement, 200 caractères au plus, l'adresse lue
  chez Cloudflare est proposée), `HEYPLEX_KEYSTORE_B64` (base64 lisible, de
  200 octets à 64 Kio), `HEYPLEX_KEYSTORE_PASSWORD`, `HEYPLEX_KEY_PASSWORD`,
  `HEYPLEX_KEY_ALIAS`.
- Guide « Construire l'APK » : variables lues par Gradle et commandes
  PowerShell et sh, sans aucune valeur, avec les avertissements du dépôt
  hey-plex (la clé est dans l'APK, keystore perdu = désinstaller) et celui
  sur le « \ » des chemins Windows dans `keystore.properties`.
- Modèle des apps : destination locale `coffre`, et nom dans le coffre
  différent du secret (`cle`). Une app sans secret ni variable GitHub ne lit
  plus GitHub. Plantages et ancienne sauvegarde restent propres à
  HeyWatchlist, l'empreinte SHA-1 aux apps qui ont une clé Android : refus codé
  pour les autres.

## 0.7.0 — 2026-12-05

- Mes apps : Hey Tesla (suivi des recharges). Le kit crée `APP_KEY` et l'envoie
  au même moment à l'APK (secret GitHub) et au Worker `hey-tesla` : si une seule
  des deux destinations en avait une, les deux reçoivent la nouvelle, sinon l'app
  serait refusée. Il crée aussi la clé de signature Android (alias `heytesla`)
  et envoie `ANDROID_KEYSTORE_B64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` et
  `KEY_PASSWORD`. Le Client ID et le Client Secret de l'application Tesla se
  saisissent dans la page et partent au Worker.
- Le guide Tesla reprend le guide de mise en service du dépôt hey-tesla : il
  n'a pas été revérifié sur la documentation Tesla (écrit dans le guide).
- Les cartes de saisie ne s'affichent que pour l'app qui les utilise, et la
  reprise de l'ancienne sauvegarde seulement pour HeyWatchlist.

## 0.6.0 — 2026-11-30

- Mes apps, HeyWatchlist : `DEMO_CODE`, le code de démonstration que les
  relecteurs d'Apple et de Google saisissent dans l'app (notes de revue).
  Créé par le kit, envoyé au Worker, lisible avec « Afficher ».
- Une valeur générée qu'on peut afficher peut aussi être renvoyée : elle est
  alors remplacée par une nouvelle (changer le code de démonstration).

## 0.5.1 — 2026-11-29

- Mes apps, HeyWatchlist : `TMDB_API_KEY` part aussi en secret GitHub, pour
  les captures des stores lancées à la main, qui y prennent les vraies
  affiches.

## 0.5.0 — 2026-11-28

- Mes apps, HeyWatchlist : l'APK admin part par Firebase App Distribution
  (le dépôt de l'app est public, ses artefacts aussi). Deux secrets GitHub :
  `FIREBASE_DISTRIBUTION_KEY`, la clé JSON du compte de service au rôle
  « Firebase App Distribution Admin », vérifiée avant l'envoi, et
  `FIREBASE_TESTERS`, l'e-mail qui reçoit l'APK (secret, pour ne jamais
  paraître dans un journal public).
- Guide « APK admin privé (Firebase App Distribution) », avec ses sources.

## 0.4.0 — 2026-11-27

- Mes apps, HeyWatchlist : deux nouvelles valeurs pour la publication.
  `PLAY_SERVICE_ACCOUNT_JSON` (secret GitHub), la clé JSON du compte de
  service qui envoie l'AAB sur le test fermé Google Play, vérifiée avant
  l'envoi (type `service_account`, clé RSA lisible). `PRIVACY_CONTACT`
  (serveur), l'e-mail affiché par la politique de confidentialité.
- Guides « Envoi automatique sur Google Play » et « Contact de la politique de
  confidentialité », avec leurs sources.

## 0.3.1 — 2026-11-27

- Plantages : le kit vérifie d'abord l'export (liste des tables du dataset
  `firebase_crashlytics`) et distingue « lien BigQuery absent » de « lien fait,
  premier export attendu ». Une table générique sans correspondance (« does not
  match any table ») n'est plus prise pour une requête fautive.
- Vraie erreur de BigQuery : sa réponse, nettoyée, s'affiche sous le message.

## 0.3.0 — 2026-11-27

- Page Plantages : les plantages Crashlytics de HeyWatchlist (app publique et
  admin), lus dans l'export BigQuery avec le compte de service Google du
  coffre, regroupés par problème, sur 24 heures, 7 ou 30 jours. Requête en
  lecture seule, plafonnée à 1 Go lu.
- Bouton « Copier le rapport pour Claude » : un rapport Markdown sans secret
  ni donnée personnelle (e-mails, paramètres d'URL et longues clés masqués).
- Guide pour activer l'export BigQuery et donner les deux rôles de lecture au
  compte de service.

## 0.2.3 — 2026-11-27

- Clé Android : keytool est lancé en anglais. Sur un Windows en français, il
  écrivait « SHA1 : » et le kit ne trouvait pas l'empreinte.
- Échec de Java : message précis (mot de passe de la clé qui ne correspond
  pas, clé absente du fichier), sinon la ligne d'erreur de keytool.
- Lanceur : vérifie aussi Java (facultatif, seulement pour la clé Android).

## 0.2.2 — 2026-11-27

- Mes apps : un badge global « En place » ou « À faire » par carte, et l'état
  à côté de chaque champ. Une valeur déjà en place sur le serveur l'indique
  dans son champ, et les champs passent sous « Remplacer une valeur ».
- Connexion avec Google : rappelle ce que le kit ne peut pas vérifier
  (clients Android, publication de l'app).

## 0.2.1 — 2026-11-27

- Connexions : la dernière vérification de chaque connexion (état, date et
  nom du compte, jamais la clé) est gardée dans le coffre et réaffichée au
  lancement suivant. Elle est effacée si la clé change depuis l'onglet Coffre.

## 0.2.0 — 2026-11-27

- Page Mes apps, pour HeyWatchlist : état de chaque secret et variable GitHub
  et de chaque secret du Worker, envoi de ce qui manque depuis le coffre
  (secrets GitHub par GitHub CLI, le reste par les API GitHub et Cloudflare),
  correction des variables à la mauvaise valeur.
- Création des clés internes (sessions, réglages admin, phrase des
  certificats, code administrateur) et de la clé de signature Android (Java),
  rangées dans le coffre avant l'envoi ; jamais de remplacement d'une valeur
  dont dépend l'existant.
- Guides pas à pas tirés des documentations officielles : connexion avec
  Google (Branding, Audience, clients Web, iOS et Android avec l'empreinte
  SHA-1), google-services.json, clés Sign in with Apple et APNs, jeton du
  dépôt des certificats iOS.
- Reprise de l'ancienne sauvegarde des scripts PowerShell.
- Lanceur : un dossier du kit copié sans Git se relie à GitHub sur place
  (bouton « Relier à GitHub et mettre à jour »), sans rien supprimer.

## 0.1.0 — 2026-11-27

- Serveur local sur `127.0.0.1` : jeton d'ouverture, cookie de session strict,
  contrôle de l'hôte, CSP stricte.
- Coffre chiffré (scrypt + AES-256-GCM), un fichier, sauvegarde `.bak`,
  verrouillage après 15 minutes sans activité, changement du mot de passe
  maître.
- Page Connexions : GitHub, Cloudflare, Apple, Google (Firebase), TMDB, avec
  guides pas à pas tirés des documentations officielles et vérification en
  lecture seule.
- Page Coffre : liste sans valeurs, ajout, remplacement, suppression.
- App de lancement Windows (artefact Claude installable, `lanceur/`) :
  vérifie Node et Git, télécharge, démarre et arrête le kit.
