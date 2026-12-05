// Serveur local : protections d'accès et parcours complet, sans vrai service.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Coffre } from "../src/coffre.mjs";
import { creerServeur } from "../src/serveur.mjs";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const JETON = "jeton-de-test";
const MOT = "mot de passe maître de test";

let serveur;
let port;
let coffre;
let cookie;
let horloge = 0;
const appelsReseau = [];

// Requête brute : permet de fixer l'en-tête Host comme le ferait un autre site.
function requete({ methode = "GET", chemin, entetes = {}, corps }) {
  return new Promise((resolve, reject) => {
    const donnees = corps === undefined ? undefined : JSON.stringify(corps);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: methode,
        path: chemin,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...(donnees ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(donnees) } : {}),
          ...entetes,
        },
      },
      (res) => {
        const morceaux = [];
        res.on("data", (m) => morceaux.push(m));
        res.on("end", () => {
          const texte = Buffer.concat(morceaux).toString();
          let json = null;
          try {
            json = JSON.parse(texte);
          } catch {
            // page HTML ou texte
          }
          resolve({ statut: res.statusCode, entetes: res.headers, texte, json });
        });
      },
    );
    req.on("error", reject);
    if (donnees) req.write(donnees);
    req.end();
  });
}

const api = (methode, chemin, corps) =>
  requete({ methode, chemin, corps, entetes: { Cookie: cookie, "X-Hey-Kit": "1" } });

before(async () => {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "hey-kit-"));
  coffre = new Coffre(path.join(dossier, "coffre.hey-kit"), { kdf: { N: 2 ** 10, r: 8, p: 1 } });
  const fetchFn = async (url) => {
    appelsReseau.push(String(url));
    return new Response(JSON.stringify({ login: "exemple" }), { status: 200 });
  };
  serveur = creerServeur({
    coffre,
    jeton: JETON,
    dossierPublic: PUBLIC,
    version: "0.0.0",
    fetchFn,
    delaiVerrouillage: 1000,
    maintenant: () => horloge,
  });
  await new Promise((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  port = serveur.address().port;
});

after(() => serveur.close());

test("sans le jeton : pas de session", async () => {
  assert.equal((await requete({ chemin: "/ouvrir?t=mauvais" })).statut, 403);
  assert.equal((await requete({ chemin: "/" })).statut, 403);
  assert.equal((await requete({ chemin: "/api/etat", entetes: { "X-Hey-Kit": "1" } })).statut, 403);
});

test("le lien d'ouverture donne un cookie de session strict", async () => {
  const reponse = await requete({ chemin: `/ouvrir?t=${JETON}` });
  assert.equal(reponse.statut, 303);
  assert.equal(reponse.entetes.location, "/");
  const brut = reponse.entetes["set-cookie"][0];
  assert.match(brut, /HttpOnly/);
  assert.match(brut, /SameSite=Strict/);
  cookie = brut.split(";")[0];
  const page = await requete({ chemin: "/", entetes: { Cookie: cookie } });
  assert.equal(page.statut, 200);
  assert.match(page.entetes["content-security-policy"], /default-src 'none'/);
  assert.match(page.texte, /hey-kit/);
});

test("un autre nom d'hôte est refusé (DNS rebinding)", async () => {
  const reponse = await requete({ chemin: "/api/etat", entetes: { Host: "attaquant.example", Cookie: cookie, "X-Hey-Kit": "1" } });
  assert.equal(reponse.statut, 421);
});

test("l'API exige l'en-tête X-Hey-Kit et du JSON", async () => {
  assert.equal((await requete({ chemin: "/api/etat", entetes: { Cookie: cookie } })).statut, 403);
  const formulaire = await requete({
    methode: "POST",
    chemin: "/api/coffre/creer",
    entetes: { Cookie: cookie, "X-Hey-Kit": "1", "Content-Type": "application/x-www-form-urlencoded" },
  });
  assert.equal(formulaire.statut, 400);
  assert.equal(await coffre.existe(), false);
});

test("parcours : créer, enregistrer une connexion, vérifier, verrouiller", async () => {
  assert.equal((await api("GET", "/api/etat")).json.coffre, "absent");
  assert.equal((await api("POST", "/api/coffre/creer", { motDePasse: "court" })).json.erreur, "mot-de-passe-court");
  assert.equal((await api("POST", "/api/coffre/creer", { motDePasse: MOT })).statut, 200);
  assert.equal((await api("GET", "/api/etat")).json.coffre, "ouvert");

  const enregistre = await api("POST", "/api/connexions/enregistrer", {
    id: "github",
    champs: { GITHUB_TOKEN: { valeur: "ghp_valeur_secrete" } },
  });
  assert.deepEqual(enregistre.json.verification.etat, "ok");
  assert.equal(appelsReseau.at(-1), "https://api.github.com/user");

  const connexions = await api("GET", "/api/connexions");
  assert.ok(!connexions.texte.includes("ghp_valeur_secrete"));
  const github = connexions.json.connexions.find((c) => c.id === "github");
  assert.equal(github.champs[0].present, true);
  assert.equal(github.verification.etat, "ok");

  const liste = await api("GET", "/api/coffre");
  assert.ok(!liste.texte.includes("ghp_valeur_secrete"));
  assert.equal(liste.json.dossiers.Commun[0].nom, "GITHUB_TOKEN");

  const invalide = await api("POST", "/api/connexions/enregistrer", {
    id: "cloudflare",
    champs: { CLOUDFLARE_ACCOUNT_ID: { valeur: "pas-un-id" } },
  });
  assert.deepEqual(invalide.json.verification, { etat: "invalide", champ: "CLOUDFLARE_ACCOUNT_ID" });

  assert.equal((await api("POST", "/api/coffre/verrouiller", {})).statut, 200);
  assert.equal((await api("GET", "/api/connexions")).statut, 423);
  assert.equal((await api("POST", "/api/coffre/ouvrir", { motDePasse: "faux" })).statut, 401);
  assert.equal((await api("POST", "/api/coffre/ouvrir", { motDePasse: MOT })).statut, 200);

  // La dernière vérification survit au verrouillage (et donc à un redémarrage).
  const rouvert = (await api("GET", "/api/connexions")).json.connexions.find((c) => c.id === "github");
  assert.equal(rouvert.verification.etat, "ok");
  assert.equal(rouvert.verification.le, new Date(0).toISOString());
  assert.ok(!JSON.stringify(rouvert).includes("ghp_valeur_secrete"));

  // Changer la clé depuis l'onglet Coffre efface l'ancien résultat.
  await api("POST", "/api/coffre/ecrire", { dossier: "Commun", nom: "GITHUB_TOKEN", valeur: "ghp_autre" });
  const change = (await api("GET", "/api/connexions")).json.connexions.find((c) => c.id === "github");
  assert.equal(change.verification, null);
});

test("Mes apps : liste, valeurs jamais lisibles sauf le code administrateur", async () => {
  assert.deepEqual((await api("GET", "/api/apps")).json.apps, [
    { id: "heywatchlist", nom: "HeyWatchlist", plantages: true },
    { id: "heytesla", nom: "Hey Tesla", plantages: false },
    { id: "heyplex", nom: "HeyPlex", plantages: false },
  ]);
  assert.equal((await api("POST", "/api/apps/afficher", { id: "heywatchlist", nom: "CREDENTIALS_KEY" })).json.erreur, "requete-invalide");
  assert.equal((await api("POST", "/api/apps/etat", { id: "inconnue" })).statut, 400);
  assert.equal((await api("POST", "/api/coffre/verrouiller", {})).statut, 200);
  assert.equal((await api("POST", "/api/apps/etat", { id: "heywatchlist" })).statut, 423);
  assert.equal((await api("POST", "/api/coffre/ouvrir", { motDePasse: MOT })).statut, 200);
});

test("Mes apps : HeyPlex, sans plantages, et seule la clé de l'API est lisible", async () => {
  const avant = appelsReseau.length;
  // Seul le dépôt hey-plex est lu (jeton GitHub de Connexions) ; Cloudflare n'est pas rempli.
  const horsGithub = () => appelsReseau.slice(avant).filter((url) => !url.startsWith("https://api.github.com/repos/Shweepsi/hey-plex/"));
  const etat = await api("POST", "/api/apps/etat", { id: "heyplex" });
  assert.equal(etat.statut, 200);
  assert.deepEqual(etat.json.acces, { github: "injoignable", worker: "incomplet", url: null });
  assert.equal(etat.json.ancien, false);
  assert.deepEqual(horsGithub(), [], "Cloudflare jamais appelé");

  const cle = "clef".repeat(10);
  await api("POST", "/api/coffre/ecrire", { dossier: "HeyPlex", nom: "HEYPLEX_API_KEY", valeur: cle });
  assert.deepEqual((await api("POST", "/api/apps/afficher", { id: "heyplex", nom: "API_KEY" })).json, { valeur: cle });
  assert.equal((await api("POST", "/api/apps/afficher", { id: "heyplex", nom: "HEYPLEX_KEY_PASSWORD" })).json.erreur, "requete-invalide");
  assert.ok(!(await api("POST", "/api/apps/etat", { id: "heyplex" })).texte.includes(cle));

  assert.deepEqual((await api("POST", "/api/apps/saisir", { id: "heyplex", nom: "HEYPLEX_API_URL", valeur: "http://exemple.invalid" })).json, { etat: "invalide" });
  assert.deepEqual((await api("POST", "/api/apps/saisir", { id: "heyplex", nom: "HEYPLEX_API_URL", valeur: "https://heyplex-api.exemple.workers.dev" })).json, { etat: "ok" });

  // Sans Cloudflare ni GitHub lisible, rien ne part.
  assert.deepEqual((await api("POST", "/api/apps/envoyer", { id: "heyplex" })).json.resultats, []);
  assert.deepEqual(horsGithub(), []);

  // Plantages, ancienne sauvegarde et empreinte sont propres à HeyWatchlist : refus codé.
  for (const [chemin, corps] of [
    ["/api/plantages", { id: "heyplex", jours: 7 }],
    ["/api/apps/importer-ancien", { id: "heyplex" }],
    ["/api/apps/empreinte", { id: "heyplex" }],
  ]) {
    const refus = await api("POST", chemin, corps);
    assert.equal(refus.statut, 400, chemin);
    assert.equal(refus.json.erreur, "requete-invalide", chemin);
  }
  assert.deepEqual(horsGithub(), []);
});

test("route inconnue et corps trop gros", async () => {
  assert.equal((await api("GET", "/api/rien")).statut, 404);
  const gros = await api("POST", "/api/coffre/ecrire", { dossier: "Commun", nom: "GROS", valeur: "x".repeat(3 * 1024 * 1024) });
  assert.equal(gros.json.erreur, "trop-gros");
});
