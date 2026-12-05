// HeyPlex : un seul secret de Worker (API_KEY, rangé sous HEYPLEX_API_KEY dans le
// coffre), le reste ne vit que dans le coffre. Cloudflare simulé, valeurs fictives.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { afficher, app, empreinteAndroid, envoyerApp, etatApp, importerAncien, saisir } from "../src/apps.mjs";
import { Coffre, ErreurCoffre } from "../src/coffre.mjs";
import { creerOutils } from "../src/outils.mjs";
import { lirePlantages } from "../src/plantages.mjs";

const CF = "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/workers";
const CLE = "clef".repeat(10); // 40 caractères, fictive
const DOSSIER = "HeyPlex";

let coffre;
let distant;
let appels;
let lancements;

// Faux Cloudflare : le Worker heyplex-api, ses secrets, son sous-domaine.
async function fetchFn(url, options = {}) {
  const methode = options.method ?? "GET";
  appels.push(`${methode} ${url}`);
  const json = (corps, status = 200) => new Response(JSON.stringify(corps), { status });
  if (url === `${CF}/scripts/heyplex-api/secrets` && methode === "GET") {
    if (distant.workerAbsent) return json({ success: false }, 404);
    return json({ success: true, result: [...distant.worker].map((name) => ({ name, type: "secret_text" })) });
  }
  if (url === `${CF}/scripts/heyplex-api/secrets` && methode === "PUT") {
    const { name, text } = JSON.parse(options.body);
    if (distant.statutPut) return json({ success: false }, distant.statutPut);
    distant.envois.push({ name, text, dansLeCoffre: coffre.present(DOSSIER, "HEYPLEX_API_KEY") });
    distant.worker.add(name);
    return json({ success: true, result: { name } });
  }
  if (url === `${CF}/subdomain`) return json({ success: true, result: { subdomain: "exemple" } });
  return json({}, 500);
}

// gh et keytool ne doivent jamais être lancés pour HeyPlex.
const outils = () =>
  creerOutils(async (commande, args) => {
    lancements.push({ commande, args });
    return { code: -1, sortie: "", erreur: "" };
  });

const ecritures = () => appels.filter((appel) => !appel.startsWith("GET "));

async function brancherCloudflare() {
  await coffre.ecrire("Commun", "CLOUDFLARE_API_TOKEN", { valeur: "jeton-cf" });
  await coffre.ecrire("Commun", "CLOUDFLARE_ACCOUNT_ID", { valeur: "0123456789abcdef0123456789abcdef" });
}

const etats = async () => Object.fromEntries((await etatApp(coffre, "heyplex", { fetchFn })).elements.map((e) => [e.nom, e]));

beforeEach(async () => {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "hey-kit-heyplex-"));
  coffre = new Coffre(path.join(dossier, "coffre.hey-kit"), { kdf: { N: 2 ** 10, r: 8, p: 1 } });
  await coffre.creer("mot de passe de test assez long");
  distant = { worker: new Set(), envois: [] };
  appels = [];
  lancements = [];
});

test("sans Cloudflare : aucun appel (GitHub non plus), le coffre seul est connu", async () => {
  // Un jeton GitHub dans le coffre ne déclenche rien : HeyPlex n'a ni secret ni variable GitHub.
  await coffre.ecrire("Commun", "GITHUB_TOKEN", { valeur: "github_pat_test" });
  await coffre.ecrire(DOSSIER, "HEYPLEX_KEY_ALIAS", { valeur: "heyplex" });
  const etat = await etatApp(coffre, "heyplex", { fetchFn });
  assert.deepEqual(etat.acces, { github: "non-utilise", worker: "incomplet", url: null });
  assert.equal(etat.ancien, false);
  assert.equal(etat.dossier, "HeyPlex");
  assert.equal(appels.length, 0);
  const par = Object.fromEntries(etat.elements.map((e) => [e.nom, e]));
  assert.deepEqual(Object.keys(par), [
    "API_KEY",
    "HEYPLEX_API_URL",
    "HEYPLEX_KEYSTORE_B64",
    "HEYPLEX_KEYSTORE_PASSWORD",
    "HEYPLEX_KEY_PASSWORD",
    "HEYPLEX_KEY_ALIAS",
  ]);
  assert.equal(par.API_KEY.etat, "inconnu", "le Worker n'est pas lisible");
  assert.deepEqual(par.API_KEY.destinations, [
    { type: "coffre", present: false },
    { type: "worker", present: null },
  ]);
  assert.equal(par.HEYPLEX_KEY_ALIAS.etat, "en-place");
  assert.deepEqual(par.HEYPLEX_KEY_ALIAS.destinations, [{ type: "coffre", present: true }]);
  assert.equal(par.HEYPLEX_KEYSTORE_B64.etat, "a-fournir");
  assert.equal(par.HEYPLEX_API_URL.etat, "a-fournir");
});

test("état de la clé de l'API : coffre et Worker heyplex-api", async () => {
  await brancherCloudflare();

  // Ni dans le coffre ni sur le Worker : le kit la créera.
  let etat = await etatApp(coffre, "heyplex", { fetchFn });
  assert.deepEqual(etat.acces, { github: "non-utilise", worker: "ok", url: "https://heyplex-api.exemple.workers.dev" });
  let cle = etat.elements[0];
  assert.deepEqual(
    { nom: cle.nom, etat: cle.etat, local: cle.local, afficher: cle.afficher, conserver: cle.conserver, cleCoffre: cle.cleCoffre, source: cle.source },
    { nom: "API_KEY", etat: "a-envoyer", local: false, afficher: true, conserver: true, cleCoffre: "HEYPLEX_API_KEY", source: "genere" },
  );
  assert.deepEqual(cle.destinations, [
    { type: "coffre", present: false },
    { type: "worker", present: false },
  ]);

  // Dans le coffre seulement : à envoyer.
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
  cle = (await etats()).API_KEY;
  assert.equal(cle.etat, "a-envoyer");
  assert.equal(cle.local, true);

  // Dans le coffre et sur le Worker : en place.
  distant.worker.add("API_KEY");
  cle = (await etats()).API_KEY;
  assert.equal(cle.etat, "en-place");
  assert.deepEqual(cle.destinations, [
    { type: "coffre", present: true },
    { type: "worker", present: true },
  ]);

  // Sur le Worker seulement : le kit ne peut pas la retrouver, c'est à fournir (jamais recréée).
  await coffre.supprimer(DOSSIER, "HEYPLEX_API_KEY");
  cle = (await etats()).API_KEY;
  assert.equal(cle.etat, "a-fournir");
  assert.equal(cle.local, false);

  // Aucun secret n'est lu ailleurs que sur heyplex-api, aucun GitHub.
  assert.ok(appels.every((appel) => appel.startsWith("GET ") && (appel.includes("/heyplex-api/") || appel.endsWith("/subdomain"))), appels.join("\n"));
});

test("Worker introuvable : état typé, clé inconnue", async () => {
  await brancherCloudflare();
  distant.workerAbsent = true;
  const etat = await etatApp(coffre, "heyplex", { fetchFn });
  assert.equal(etat.acces.worker, "introuvable");
  assert.equal(etat.elements[0].etat, "inconnu");
});

test("envoi : la clé du coffre part une fois en API_KEY, puis plus jamais", async () => {
  await brancherCloudflare();
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });

  const premier = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(premier.resultats, [{ nom: "API_KEY", destination: "worker", resultat: "ok" }]);
  assert.deepEqual(distant.envois, [{ name: "API_KEY", text: CLE, dansLeCoffre: true }]);
  assert.equal((await etats()).API_KEY.etat, "en-place");

  const second = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(second.resultats, []);
  assert.equal(distant.envois.length, 1);
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, CLE);
  assert.equal(lancements.length, 0, "ni gh ni keytool");
});

test("une valeur conservée n'est jamais remplacée, même sur demande", async () => {
  await brancherCloudflare();
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
  distant.worker.add("API_KEY");
  const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer: ["API_KEY"] });
  assert.deepEqual(resultats, []);
  assert.equal(distant.envois.length, 0);
  assert.deepEqual(ecritures(), []);
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, CLE);
});

test("clé absente du coffre : créée (64 caractères sûrs), rangée avant l'envoi, puis envoyée", async () => {
  await brancherCloudflare();
  const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(resultats, [
    { nom: "API_KEY", destination: "coffre", resultat: "genere" },
    { nom: "API_KEY", destination: "worker", resultat: "ok" },
  ]);
  const rangee = coffre.lire(DOSSIER, "HEYPLEX_API_KEY");
  assert.equal(rangee.type, "texte");
  assert.ok(rangee.valeur.length >= 32);
  assert.match(rangee.valeur, /^[0-9a-f]{64}$/, "sûre dans un en-tête, une URL, une variable d'environnement");
  assert.equal(distant.envois.length, 1);
  assert.equal(distant.envois[0].text, rangee.valeur);
  assert.equal(distant.envois[0].dansLeCoffre, true, "rangée avant l'envoi");
  assert.equal(coffre.present(DOSSIER, "API_KEY"), false, "le coffre garde le nom HEYPLEX_API_KEY");
  // Deux créations ne donnent pas la même clé.
  const autre = await fs.mkdtemp(path.join(os.tmpdir(), "hey-kit-heyplex-"));
  const coffre2 = new Coffre(path.join(autre, "coffre.hey-kit"), { kdf: { N: 2 ** 10, r: 8, p: 1 } });
  await coffre2.creer("mot de passe de test assez long");
  await coffre2.ecrire("Commun", "CLOUDFLARE_API_TOKEN", { valeur: "jeton-cf" });
  await coffre2.ecrire("Commun", "CLOUDFLARE_ACCOUNT_ID", { valeur: "0123456789abcdef0123456789abcdef" });
  distant.worker.clear();
  await envoyerApp(coffre2, "heyplex", { fetchFn, outils: outils() });
  assert.notEqual(coffre2.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, rangee.valeur);
});

test("rien n'est créé ni envoyé quand le Worker est illisible, ou qu'il a déjà sa clé", async () => {
  // Cloudflare pas rempli : on ne crée pas une clé qui ne pourrait pas partir.
  let resultat = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(resultat.resultats, []);
  assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_KEY"), false);

  // Le Worker a déjà une clé que le coffre n'a pas : une nouvelle casserait l'APK installée.
  await brancherCloudflare();
  distant.worker.add("API_KEY");
  resultat = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer: ["API_KEY"] });
  assert.deepEqual(resultat.resultats, []);
  assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_KEY"), false);
  assert.deepEqual(ecritures(), []);
});

// Hey Tesla renouvelle APP_KEY partout quand une seule destination l'a (toutRenouveler).
// Pour HeyPlex, remplacer la clé casserait l'APK installée : aucune des situations
// ci-dessous ne doit la créer, la remplacer ni la renvoyer à tort, avec ou sans « remplacer ».
for (const remplacer of [[], ["API_KEY"]]) {
  const suffixe = remplacer.length > 0 ? " (avec remplacer)" : "";

  test(`jamais renouvelée : coffre vide, Worker qui l'a déjà${suffixe}`, async () => {
    await brancherCloudflare();
    distant.worker.add("API_KEY");
    const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer });
    assert.deepEqual(resultats, [], "rien de créé, rien d'envoyé");
    assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_KEY"), false, "aucune clé créée dans le coffre");
    assert.deepEqual(ecritures(), []);
  });

  test(`jamais renouvelée : dans le coffre seulement, la même clé part et reste${suffixe}`, async () => {
    await brancherCloudflare();
    await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
    const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer });
    assert.deepEqual(resultats, [{ nom: "API_KEY", destination: "worker", resultat: "ok" }], "aucune nouvelle clé");
    assert.deepEqual(distant.envois, [{ name: "API_KEY", text: CLE, dansLeCoffre: true }]);
    assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, CLE);
  });

  test(`jamais renouvelée : des deux côtés, rien ne bouge${suffixe}`, async () => {
    await brancherCloudflare();
    await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
    distant.worker.add("API_KEY");
    const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer });
    assert.deepEqual(resultats, []);
    assert.deepEqual(ecritures(), []);
    assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, CLE);
  });

  test(`jamais renouvelée : Worker illisible, rien n'est créé ni envoyé${suffixe}`, async () => {
    await brancherCloudflare();
    distant.workerAbsent = true;
    let resultat = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer });
    assert.deepEqual(resultat.resultats, []);
    assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_KEY"), false);
    await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
    resultat = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils(), remplacer });
    assert.deepEqual(resultat.resultats, []);
    assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, CLE);
    assert.deepEqual(ecritures(), []);
  });
}

test("une clé du coffre que le Worker refuserait n'est pas envoyée", async () => {
  await brancherCloudflare();
  // Le Worker lit « Authorization: Bearer <clé> » : au moins 32 caractères visibles, sans espace ni fin de ligne.
  for (const mauvaise of ["courte", `${CLE}\n`, `${CLE} `, ` ${CLE}`, `${CLE.slice(0, 20)} ${CLE.slice(20)}`, `${CLE.slice(0, 36)}clé!`, `${CLE}\u0000`]) {
    await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: mauvaise });
    const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
    assert.deepEqual(resultats, [{ nom: "API_KEY", destination: "worker", resultat: "cle-invalide" }], JSON.stringify(mauvaise));
    assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, mauvaise, "le coffre n'est pas touché");
  }
  assert.equal(distant.envois.length, 0);
  assert.deepEqual(ecritures(), []);
  // Une clé en base64 (« + », « / », « = ») reste acceptée.
  const base64 = Buffer.alloc(32, 9).toString("base64");
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: base64 });
  const { resultats } = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(resultats, [{ nom: "API_KEY", destination: "worker", resultat: "ok" }]);
  assert.equal(distant.envois[0].text, base64);
});

test("envoi refusé par Cloudflare : la clé créée reste dans le coffre, et c'est la même qui part ensuite", async () => {
  await brancherCloudflare();
  distant.statutPut = 403;
  const premier = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(premier.resultats, [
    { nom: "API_KEY", destination: "coffre", resultat: "genere" },
    { nom: "API_KEY", destination: "worker", resultat: "interdit" },
  ]);
  const cle = coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur;
  assert.match(cle, /^[0-9a-f]{64}$/);
  assert.equal(distant.worker.has("API_KEY"), false);
  assert.equal((await etats()).API_KEY.etat, "a-envoyer");

  // Panne du service : même clé, rien de recréé.
  distant.statutPut = 500;
  const second = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(second.resultats, [{ nom: "API_KEY", destination: "worker", resultat: "injoignable" }]);
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, cle);

  // Le service répond enfin : c'est la clé du coffre, pas une nouvelle, qui part.
  distant.statutPut = undefined;
  const troisieme = await envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() });
  assert.deepEqual(troisieme.resultats, [{ nom: "API_KEY", destination: "worker", resultat: "ok" }]);
  assert.deepEqual(distant.envois, [{ name: "API_KEY", text: cle, dansLeCoffre: true }]);
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_KEY").valeur, cle);
  assert.equal((await etats()).API_KEY.etat, "en-place");
});

test("écriture du coffre en échec : rien n'est envoyé", async () => {
  await brancherCloudflare();
  coffre.ecrire = async () => {
    throw new ErreurCoffre("ecriture");
  };
  await assert.rejects(envoyerApp(coffre, "heyplex", { fetchFn, outils: outils() }), { code: "ecriture" });
  assert.equal(distant.envois.length, 0);
  assert.deepEqual(ecritures(), [], "aucune requête d'écriture vers Cloudflare");
  assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_KEY"), false);
  assert.equal(distant.worker.has("API_KEY"), false);
});

test("les valeurs du coffre seul ne partent nulle part, même sur demande", async () => {
  await brancherCloudflare();
  await coffre.ecrire("Commun", "GITHUB_TOKEN", { valeur: "github_pat_test" });
  await saisir(coffre, "heyplex", "HEYPLEX_API_URL", { valeur: "https://heyplex-api.exemple.workers.dev" });
  await saisir(coffre, "heyplex", "HEYPLEX_KEYSTORE_B64", { valeur: Buffer.alloc(300, 7).toString("base64") });
  await saisir(coffre, "heyplex", "HEYPLEX_KEYSTORE_PASSWORD", { valeur: "mdp-store-de-test" });
  await saisir(coffre, "heyplex", "HEYPLEX_KEY_PASSWORD", { valeur: "mdp-cle-de-test" });
  await saisir(coffre, "heyplex", "HEYPLEX_KEY_ALIAS", { valeur: "heyplex" });
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
  distant.worker.add("API_KEY");

  const par = await etats();
  assert.ok(Object.values(par).every((e) => e.etat === "en-place"), JSON.stringify(par));

  const { resultats } = await envoyerApp(coffre, "heyplex", {
    fetchFn,
    outils: outils(),
    remplacer: ["HEYPLEX_API_URL", "HEYPLEX_KEYSTORE_B64", "HEYPLEX_KEYSTORE_PASSWORD", "HEYPLEX_KEY_PASSWORD", "HEYPLEX_KEY_ALIAS", "API_KEY"],
  });
  assert.deepEqual(resultats, []);
  assert.deepEqual(ecritures(), [], "aucune écriture, nulle part");
  assert.ok(appels.every((appel) => appel.includes("cloudflare.com")), "GitHub n'est jamais appelé");
  assert.equal(lancements.length, 0);
});

test("saisie : adresse en https seulement", async () => {
  const url = (valeur) => saisir(coffre, "heyplex", "HEYPLEX_API_URL", { valeur });
  for (const mauvaise of [
    "http://heyplex-api.exemple.workers.dev",
    "heyplex-api.exemple.workers.dev",
    "ftp://heyplex-api.exemple.workers.dev",
    "https://heyplex-api.exemple.workers.dev?cle=1",
    "https://heyplex-api.exemple.workers.dev/#haut",
    "https://utilisateur@heyplex-api.exemple.workers.dev",
    "https://heyplex api.exemple.workers.dev",
    "https://",
    "https://exemple",
  ]) {
    assert.equal((await url(mauvaise)).etat, "invalide", mauvaise);
  }
  assert.equal(coffre.present(DOSSIER, "HEYPLEX_API_URL"), false);
  assert.equal((await url("  https://heyplex-api.exemple.workers.dev  ")).etat, "ok");
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_URL").valeur, "https://heyplex-api.exemple.workers.dev");
  assert.equal((await url("https://api.exemple.fr/heyplex")).etat, "ok");
  // 200 caractères au plus.
  const debut = "https://exemple.fr/";
  assert.equal((await url(debut + "p".repeat(200 - debut.length))).etat, "ok");
  assert.equal((await url(debut + "p".repeat(201 - debut.length))).etat, "invalide");
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_API_URL").valeur.length, 200);
});

test("saisie : keystore en base64 lisible et assez long", async () => {
  const keystore = (valeur) => saisir(coffre, "heyplex", "HEYPLEX_KEYSTORE_B64", { valeur });
  const b64 = (octets) => Buffer.alloc(octets, 7).toString("base64");
  assert.equal((await keystore("pas du base64 !!")).etat, "invalide");
  assert.equal((await keystore(b64(300).slice(0, -1))).etat, "invalide", "longueur qui n'est pas un multiple de 4");
  assert.equal((await keystore(`${b64(300)}\n${b64(300)}`)).etat, "invalide", "deux blocs collés");
  assert.equal((await keystore(b64(50))).etat, "invalide", "trop petit pour un keystore");
  assert.equal((await keystore(b64(199))).etat, "invalide");
  assert.equal(coffre.present(DOSSIER, "HEYPLEX_KEYSTORE_B64"), false);
  assert.equal((await keystore(b64(200))).etat, "ok");
  const long = b64(3000);
  assert.equal((await keystore(`${long}\n`)).etat, "ok");
  const rangee = coffre.lire(DOSSIER, "HEYPLEX_KEYSTORE_B64");
  assert.equal(rangee.type, "texte");
  assert.equal(rangee.valeur, long);
  // 64 Kio de texte au plus.
  assert.equal((await keystore(b64(49152))).etat, "ok", "65 536 caractères");
  assert.equal((await keystore(b64(49153))).etat, "invalide", "65 540 caractères");
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_KEYSTORE_B64").valeur.length, 65536);
});

test("saisie : mots de passe gardés tels quels, alias simple", async () => {
  const mdp = (nom, valeur) => saisir(coffre, "heyplex", nom, { valeur });
  assert.equal((await mdp("HEYPLEX_KEYSTORE_PASSWORD", "   ")).etat, "invalide");
  assert.equal((await mdp("HEYPLEX_KEYSTORE_PASSWORD", "deux\nlignes")).etat, "invalide");
  assert.equal((await mdp("HEYPLEX_KEYSTORE_PASSWORD", "x".repeat(257))).etat, "invalide");
  assert.equal((await mdp("HEYPLEX_KEYSTORE_PASSWORD", " mdp de test avec espaces ")).etat, "ok");
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_KEYSTORE_PASSWORD").valeur, " mdp de test avec espaces ");
  assert.equal((await mdp("HEYPLEX_KEY_PASSWORD", "mdp-de-test")).etat, "ok");

  assert.equal((await mdp("HEYPLEX_KEY_ALIAS", "mauvais alias")).etat, "invalide");
  assert.equal((await mdp("HEYPLEX_KEY_ALIAS", "heyplex")).etat, "ok");
  assert.equal(coffre.lire(DOSSIER, "HEYPLEX_KEY_ALIAS").valeur, "heyplex");
});

test("saisie : la clé de l'API et les inconnus sont refusés", async () => {
  await assert.rejects(saisir(coffre, "heyplex", "API_KEY", { valeur: CLE }), { code: "requete-invalide" });
  await assert.rejects(saisir(coffre, "heyplex", "HEYPLEX_API_KEY", { valeur: CLE }), { code: "requete-invalide" });
  await assert.rejects(saisir(coffre, "heyplex", "ANDROID_KEYSTORE_PASSWORD", { valeur: "x" }), { code: "requete-invalide" });
  await assert.rejects(saisir(coffre, "heyplex", "HEYPLEX_KEY_ALIAS", { valeur: "" }), { code: "requete-invalide" });
});

test("affichage : la clé de l'API seulement, jamais les autres valeurs", async () => {
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
  await saisir(coffre, "heyplex", "HEYPLEX_KEYSTORE_PASSWORD", { valeur: "mdp-store-de-test" });
  assert.deepEqual(afficher(coffre, "heyplex", "API_KEY"), { valeur: CLE });
  for (const nom of ["HEYPLEX_KEYSTORE_PASSWORD", "HEYPLEX_KEY_PASSWORD", "HEYPLEX_KEYSTORE_B64", "HEYPLEX_API_URL", "HEYPLEX_KEY_ALIAS", "HEYPLEX_API_KEY"]) {
    assert.throws(() => afficher(coffre, "heyplex", nom), { code: "requete-invalide" }, nom);
  }
  // Avant d'avoir une clé : rien à montrer.
  await coffre.supprimer(DOSSIER, "HEYPLEX_API_KEY");
  assert.deepEqual(afficher(coffre, "heyplex", "API_KEY"), { valeur: null });
  // L'état n'expose aucune valeur, pas même celles qu'on peut afficher.
  await coffre.ecrire(DOSSIER, "HEYPLEX_API_KEY", { valeur: CLE });
  await brancherCloudflare();
  const etat = JSON.stringify(await etatApp(coffre, "heyplex", { fetchFn }));
  assert.ok(!etat.includes(CLE) && !etat.includes("mdp-store-de-test") && !etat.includes("jeton-cf"));
});

test("plantages, ancienne sauvegarde et empreinte SHA-1 : refus codé, sans plantage", async () => {
  // Même un ANDROID_KEYSTORE traînant dans le dossier ne lance pas keytool.
  await coffre.ecrire(DOSSIER, "ANDROID_KEYSTORE", { type: "fichier", valeur: Buffer.from("keystore").toString("base64") });
  await coffre.ecrire(DOSSIER, "ANDROID_KEYSTORE_PASSWORD", { valeur: "mdp" });
  await assert.rejects(empreinteAndroid(coffre, "heyplex", { outils: outils() }), { code: "requete-invalide" });
  await assert.rejects(importerAncien(coffre, "heyplex", { accueil: os.tmpdir() }), { code: "requete-invalide" });
  await assert.rejects(lirePlantages(coffre, "heyplex", { fetchFn }), { code: "requete-invalide" });
  assert.equal(lancements.length, 0);
  assert.equal(appels.length, 0);
  // Coffre verrouillé : l'erreur habituelle, pas une autre.
  coffre.verrouiller();
  await assert.rejects(empreinteAndroid(coffre, "heyplex", { outils: outils() }), { code: "verrouille" });
});

test("les trois apps sont définies, HeyWatchlist et Hey Tesla inchangées", async () => {
  // APP_KEY de Hey Tesla reste renouvelable (non conservée) ; la clé de HeyPlex ne l'est jamais.
  assert.equal(app("heytesla").elements.find((e) => e.nom === "APP_KEY").source.conserver, undefined);
  assert.equal(app("heyplex").elements.find((e) => e.nom === "API_KEY").source.conserver, true);
  assert.equal(app("heyplex").worker, "heyplex-api");
  assert.equal(app("heyplex").dossier, "HeyPlex");
  assert.equal(app("heyplex").depot, "Shweepsi/hey-plex");
  assert.equal(app("heyplex").crashlytics, undefined);
  assert.equal(app("heyplex").ancien, undefined);
  assert.equal(app("heyplex").aliasAndroid, undefined);
  assert.ok(app("heywatchlist").crashlytics && app("heywatchlist").ancien && app("heywatchlist").aliasAndroid);
  // Le coffre de HeyWatchlist garde ses noms : aucune clé « cleCoffre » n'apparaît chez elle.
  await coffre.ecrire("Commun", "GITHUB_TOKEN", { valeur: "github_pat_test" });
  const etat = await etatApp(coffre, "heywatchlist", { fetchFn: async () => new Response("{}", { status: 404 }) });
  assert.equal(etat.ancien, true);
  assert.ok(etat.elements.every((e) => !("cleCoffre" in e) && e.destinations.every((d) => d.type !== "coffre")));
  assert.equal(etat.acces.github, "introuvable", "GitHub reste lu pour HeyWatchlist");
});
