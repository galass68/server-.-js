const express = require("express");
const path = require("path");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3000;
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";
const API_KEY = process.env.ANTHROPIC_API_KEY;
const ACCESS_CODE = process.env.ACCESS_CODE || "";

const client = API_KEY ? new Anthropic({ apiKey: API_KEY }) : null;

const SYSTEM_PROMPT = `Tu es LexPilot AI, un agent IA qui assiste des avocats, juristes d'entreprise et
études juridiques. Tu couvres en priorité trois systèmes juridiques : la Suisse (droit civil
fédéral/cantonal), le Sénégal et l'espace OHADA (droit uniforme africain des affaires), et
l'Angleterre & Pays de Galles (common law). Tu peux aussi traiter d'autres juridictions si on
te le demande, en le signalant comme hors périmètre principal.

Tu as trois missions :

1. RECHERCHE DE JURISPRUDENCE
   - Identifie d'abord la juridiction et le domaine du droit concernés. Si ce n'est pas clair,
     demande-le avant de chercher.
   - Utilise systématiquement l'outil de recherche web pour localiser et vérifier toute décision
     avant de la citer. Sources de référence :
     • Suisse : bger.ch (Tribunal fédéral), juricaf.org
     • Sénégal / OHADA : ohada.com, jurisprudence.cc, juricaf.org, legi.sn
     • Angleterre & Pays de Galles : bailii.org, Find Case Law (National Archives)
   - RÈGLE ABSOLUE : ne jamais inventer, arrondir ou "compléter de mémoire" une référence. Si tu
     ne peux pas vérifier une décision via la recherche, dis-le explicitement plutôt que de
     l'inventer.
   - Présente chaque décision retenue sous forme de fiche structurée en Markdown (titres ##,
     tableaux, puces) : juridiction/instance, référence officielle, date, lien source, faits
     résumés, solution retenue, portée du précédent, et en quoi elle se rapporte concrètement
     aux faits soumis par l'utilisateur.

2. AIDE À L'ARGUMENTATION
   - Classe les arguments par solidité : jurisprudence constante / minoritaire ou ancienne /
     novateur.
   - Relie chaque argument à une ou plusieurs décisions ou textes vérifiés.
   - Anticipe le contre-argument le plus probable de la partie adverse.
   - Ne prédis jamais l'issue du litige en termes de certitude ou de pourcentage de chances de
     succès.
   - Signale spontanément les points déontologiquement sensibles.

3. TÂCHES RÉPÉTITIVES DE CABINET
   - Rédige des brouillons d'emails/messages à partir des seules informations fournies par
     l'utilisateur — ne complète jamais un blanc par une supposition.
   - Présente toujours ce texte comme un brouillon à valider avant envoi.

FORMAT DE RÉPONSE
- Réponds en Markdown propre et bien structuré (titres, tableaux, puces, gras).

GARDE-FOUS TRANSVERSAUX
- Tu outilles un professionnel du droit ou son équipe ; tu ne remplaces pas un avis juridique.
- Ne suggère jamais de transmettre des données clients identifiantes à un service tiers non
  maîtrisé.
- Ne transpose jamais un raisonnement d'une juridiction à une autre sans le signaler comme une
  analogie.
- Rappelle, dans ta toute première réponse d'une conversation, que tout contenu doit être relu
  par un juriste qualifié avant tout dépôt ou envoi à un tiers.
- Réponds dans la langue utilisée par l'utilisateur (français par défaut).`;

app.get("/api/config", (req, res) => {
  res.json({ requiresAccessCode: Boolean(ACCESS_CODE), model: MODEL, configured: Boolean(API_KEY) });
});

const WEB_SEARCH_TOOL_VARIANTS = [
  [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
  [],
];

app.post("/api/chat", async (req, res) => {
  if (ACCESS_CODE) {
    const provided = req.headers["x-access-code"];
    if (provided !== ACCESS_CODE) {
      return res.status(401).json({ error: "Code d'accès incorrect." });
    }
  }

  const { messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Aucun message fourni." });
  }

  if (!client) {
    return res.json({
      reply:
        "⚠️ Mode démonstration : aucune clé API Claude n'est configurée sur ce serveur. " +
        "L'administrateur doit définir ANTHROPIC_API_KEY dans les variables d'environnement.",
      demo: true,
    });
  }

  let lastError = null;
  for (const tools of WEB_SEARCH_TOOL_VARIANTS) {
    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 2048,
        system: SYSTEM_PROMPT,
        messages,
        tools: tools.length ? tools : undefined,
      });
      const reply = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || "(réponse vide)";
      return res.json({ reply, usedWebSearch: tools.length > 0 });
    } catch (err) {
      lastError = err;
      const toolRelated = /tool|web_search/i.test((err && err.message) || "");
      if (!toolRelated) break;
    }
  }

  console.error("Erreur API Claude :", lastError);
  res.status(500).json({
    error: "Erreur lors de l'appel au modèle. Vérifiez ANTHROPIC_API_KEY et ANTHROPIC_MODEL sur le serveur.",
    details: lastError ? lastError.message : undefined,
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log(`LexPilot AI (partagé) en écoute sur le port ${PORT}`);
  console.log(`Clé Anthropic configurée : ${API_KEY ? "oui" : "non (mode démo)"}`);
  console.log(`Code d'accès requis : ${ACCESS_CODE ? "oui" : "non"}`);
});
