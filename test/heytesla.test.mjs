// « Mes apps », Hey Tesla : GitHub, Cloudflare, gh et keytool simulés.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { envoyerApp, etatApp, saisir } from "../src/apps.mjs";
import { Coffre } from "../src/coffre.mjs";
import { creerOutils } from "../src/outils.mjs";

const DEPOT = "https://api.github.com/repos/Shweepsi/hey-tesla/actions";
const CF = "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/workers";

let coffre;
let distant;

async function fetchFn(url, options = {}) {
  const methode = options.method ?? "GET";
  const json = (corps, status = 200) => new Response(JSON.stringify(corps), { status });
  if (url.startsWith(`${DEPOT}/secrets`)) return json({ secrets: [...distant.secrets].map((name) => ({ name })) });
  if (url.startsWith(`${DEPOT}/variables`) && methode === "GET") {
    return json({ variables: [...distant.variables].map(([name, value]) => ({ name, value })) });
  }
  if (url.startsWith(`${DEPOT}/variables`)) {
    const { name, value } = JSON.parse(options.body);
    distant.variables.set(name, value);
    return json({}, 201);
  }
  if (url === `${CF}/scripts/hey-tesla/secrets` && methode === "GET") {
    return json({ success: true, result: [...distant.worker].map((name) => ({ name, type: "secret_text" })) });
  }
  if (url === `${CF}/scripts/hey-tesla/secrets` && methode === "PUT") {
    const { name, text } = JSON.parse(options.body);
    distant.worker.add(name);
    distant.valeursWorker.set(name, text);
    return json({ success: true, result: { name } });
  }
  if (url === `${CF}/subdomain`) return json({ success: true, result: { subdomain: "exemple" } });
  return json({}, 500);
}

const outils = () =>
  creerOutils(async (commande, args, { entree, cwd } = {}) => {
    if (args[0] === "--version" || args[0] === "-help") return { code: 0, sortie: "", erreur: "" };
    if (commande === "gh") {
      distant.secrets.add(args[2]);
      distant.valeursGithub.set(args[2], entree);
      return { code: 0, sortie: "", erreur: "" };
    }
    if (args.includes("-genkeypair")) {
      await fs.writeFile(path.join(cwd, "cle.jks"), "faux keystore");
      assert.ok(args.includes("heytesla"), "alias heytesla attendu");
      return { code: 0, sortie: "", erreur: "" };
    }
    return { code: 1, sortie: "", erreur: "" };
  });

beforeEach(async () => {
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), "hey-kit-tesla-"));
  coffre = new Coffre(path.join(dossier, "coffre.hey-kit"), { kdf: { N: 2 ** 10, r: 8, p: 1 } });
  await coffre.creer("mot de passe de test assez long");
  await coffre.ecrire("Commun", "GITHUB_TOKEN", { valeur: "github_pat_test" });
  await coffre.ecrire("Commun", "CLOUDFLARE_API_TOKEN", { valeur: "jeton-cf" });
  await coffre.ecrire("Commun", "CLOUDFLARE_ACCOUNT_ID", { valeur: "0123456789abcdef0123456789abcdef" });
  distant = { secrets: new Set(), variables: new Map(), worker: new Set(), valeursGithub: new Map(), valeursWorker: new Map() };
});

test("premier envoi : même APP_KEY dans l'APK et sur le Worker, clé Android créée", async () => {
  const { resultats } = await envoyerApp(coffre, "heytesla", { fetchFn, outils: outils() });
  assert.ok(resultats.every((r) => ["ok", "genere"].includes(r.resultat)), JSON.stringify(resultats));
  const cle = distant.valeursGithub.get("APP_KEY");
  assert.ok(Buffer.from(cle, "base64").length >= 32, "au moins 32 octets");
  assert.equal(distant.valeursWorker.get("APP_KEY"), cle);
  assert.equal(coffre.lire("HeyTesla", "APP_KEY").valeur, cle);
  assert.equal(distant.valeursGithub.get("ANDROID_KEYSTORE_B64"), Buffer.from("faux keystore").toString("base64"));
  assert.equal(distant.valeursGithub.get("KEY_ALIAS"), "heytesla");
  assert.equal(distant.valeursGithub.get("KEY_PASSWORD"), distant.valeursGithub.get("KEYSTORE_PASSWORD"));
  // Déploiement du Worker par la CI : mêmes valeurs communes que HeyWatchlist.
  assert.equal(distant.valeursGithub.get("CLOUDFLARE_API_TOKEN"), "jeton-cf");
  assert.equal(distant.variables.get("CLOUDFLARE_ACCOUNT_ID"), "0123456789abcdef0123456789abcdef");
  const etat = await etatApp(coffre, "heytesla", { fetchFn });
  const reste = etat.elements.filter((e) => e.etat !== "en-place").map((e) => e.nom);
  assert.deepEqual(reste.sort(), ["TESLA_CLIENT_ID", "TESLA_CLIENT_SECRET"]);
  assert.equal(etat.ancien, false);
});

test("APP_KEY déjà sur le Worker seulement : une nouvelle clé part aux deux endroits", async () => {
  distant.worker.add("APP_KEY");
  distant.valeursWorker.set("APP_KEY", "ancienne-cle");
  await envoyerApp(coffre, "heytesla", { fetchFn, outils: outils() });
  const cle = distant.valeursGithub.get("APP_KEY");
  assert.notEqual(cle, "ancienne-cle");
  assert.equal(distant.valeursWorker.get("APP_KEY"), cle);
});

test("APP_KEY en place des deux côtés : rien n'est renvoyé", async () => {
  await envoyerApp(coffre, "heytesla", { fetchFn, outils: outils() });
  const avant = distant.valeursGithub.get("APP_KEY");
  await envoyerApp(coffre, "heytesla", { fetchFn, outils: outils() });
  assert.equal(distant.valeursGithub.get("APP_KEY"), avant);
  assert.equal(distant.valeursWorker.get("APP_KEY"), avant);
});

test("saisie Tesla : valeur sans espace, puis envoi au Worker", async () => {
  assert.deepEqual(await saisir(coffre, "heytesla", "TESLA_CLIENT_ID", { valeur: "avec espace" }), { etat: "invalide" });
  assert.deepEqual(await saisir(coffre, "heytesla", "TESLA_CLIENT_ID", { valeur: "identifiant-de-test" }), { etat: "ok" });
  await saisir(coffre, "heytesla", "TESLA_CLIENT_SECRET", { valeur: "secret-de-test-1234" });
  await envoyerApp(coffre, "heytesla", { fetchFn, outils: outils() });
  assert.equal(distant.valeursWorker.get("TESLA_CLIENT_ID"), "identifiant-de-test");
  assert.equal(distant.valeursWorker.get("TESLA_CLIENT_SECRET"), "secret-de-test-1234");
});
