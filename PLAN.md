# Plugin `conversation-files` — plan

> **Historique.** Depuis le 2026-11-27, [HANDOFF.md](HANDOFF.md) fait foi : la v0.1 se fait sans
> modification du cœur de Timon (le hook `useChatMission()` ci-dessous est reporté), la conversation
> vient de l'emplacement `chat.message.action`, et les phases sont A, B, C. Ce fichier garde la
> conception de la phase 1 (2026-11-26).

> Écrit provisoirement dans `e-core/tmp/` (gitignoré) : la mission n'avait pas le droit d'écrire dans
> `~/Workspace/timon-plugins`. Destination prévue : `~/Workspace/timon-plugins/conversation-files/PLAN.md`.

Widget « Fichiers de la conversation » : liste les fichiers qui n'existent **que dans une
conversation** Timon (jamais sur le disque), les ouvre dans une fenêtre / un îlot, et permet de
télécharger leur source.

Décidé par B. le 2026-11-26 :
- un « fichier de conversation » = un document HTML de conversation (`ui_render` côté agent,
  `ctx.ui.documents` côté plugin) ;
- la mission affichée est lue par un **hook du cœur** `useChatMission()` (pas l'URL `?mission=`) ;
- un document s'ouvre dans un **iframe sur `uiDocumentUrl(id)`**, après vérification du bac à sable
  (faite, voir § Constats).

## Constats de la phase 1 (code Timon, checkout `~/Workspace/OpenSource/timon`)

Le checkout est sur `main` @ `db5abd8` (2026-11-16) : **10 jours de retard** sur le Timon installé
(0.1.10, 2026-11-24, API 19). Ex. : `useGitStackProject` est documenté mais absent du checkout.
→ `git pull` avant la phase 3, puis vérifier à nouveau les chemins ci-dessous.

### A. Quelle mission est ouverte : le hook existe déjà en interne
- `app/src/components/chat/chat-rails.tsx:170` — `useChatRail(): ChatRailValue | null`, lu dans un
  `ChatRailContext` que le chat fournit à toute carte de ses colonnes (`chat.left/right.widget`).
  `ChatRailValue` porte `currentMissionId`, `agentId`, `agent`, `slug` (projet), `missions`…
- Le widget intégré « réseau de la mission » s'en sert déjà :
  `app/src/plugins-client/missions/egress-view.tsx:325` (`chat.currentMissionId`, message
  `missionEgress.noMission` quand il n'y en a pas).
- Il **n'est pas exporté** aux plugins : `app/src/lib/plugin-host/ui-kit.ts` exporte
  `useChatMessage`, `useUiDocument`, `UiDocumentFrame`, `uiDocumentUrl`, mais rien sur la rail.
- Chaque îlot de chat a son propre `ChatRailProvider` (`chat-island-host.tsx`) : le hook donne la
  bonne mission même en multichat, ce que l'URL ne fait pas.

→ Changement du cœur minimal : exporter un hook **en lecture seule et réduit**
(`useChatMission(): { missionId: string | null; agentId: string; project: string | null } | null`),
pas `ChatRailValue` entier (il contient `onPick` et des listes internes, qui deviendraient du contrat).

### B. Ouvrir un document hors de sa carte : sûr
- `GET /api/ui-documents/:id/document` (`orchestrator/src/plugins-bundled/ui-documents/routes.ts:331`)
  exige une **session navigateur** (ni jeton de mission, ni jeton du daemon), et une mission
  visible par l'appelant, sinon 404.
- Les en-têtes viennent du serveur (`model.ts`, `DOCUMENT_CSP`) : `sandbox allow-scripts allow-forms`
  (origine opaque, **sans** `allow-same-origin`), `default-src 'none'`, `connect-src 'none'`,
  `frame-ancestors 'self'`, `no-store`. Le document ne peut pas les assouplir, et un iframe qui
  oublierait son attribut `sandbox` reste quand même dans le bac à sable.
- Hors de la carte, **pas de pont** (`window.timon`) : `timon.ready` ne se résout jamais, un formulaire
  ne peut pas répondre (c'est voulu, la réponse appartient à la carte). Pour la lecture, c'est sans
  effet. La hauteur ne suit pas le contenu : la fenêtre a sa propre barre de défilement.
- **Téléchargement de la source** : la même route renvoie le HTML (avec le bootstrap injecté quand
  `bridge === 'timon'`). Depuis la moitié navigateur, `fetch(uiDocumentUrl(id))` part avec la session
  → le bouton Télécharger est faisable sans toucher au cœur. Retirer le bootstrap injecté avant
  l'enregistrement, ou l'accepter tel quel (à trancher en phase 2).

### Liste
- `ctx.ui.documents.list({ missionId, limit })` (SDK, `ui-documents:read`, API 9) : titre, statut,
  origine, dates, sans le HTML. Limité aux missions de l'appelant dans une requête.
- Il existe aussi une route de session `GET /api/ui-documents?mission_id=` (`routes.ts:296`), mais
  elle est interne : le plugin passe par sa moitié serveur et le SDK, le contrat stable.

## Phases (une par session, `/clear` entre chaque)

### Phase 1 — vérifications et plan ✅ (2026-11-26)
Ce fichier. Rien n'est commité, rien n'est modifié dans Timon ni dans timon-plugins.

### Phase 2 — le plugin (dans `~/Workspace/timon-plugins/conversation-files/`)
Modèle : `mission-tags` (même dépôt parent, même build `scripts/build.mjs`, tests `node --test`).
- **Manifeste** : `kind: ["widget"]`, `apiVersion` = celui du hook de la phase 3 (en attendant : 19),
  permissions `ui-documents:read`, `events:subscribe`, `realtime:publish`. Rien de sensible.
  `client.slots: ["cockpit.widget"]`, `zone: 'chat.right.widget'`, `tabTitle`, `liveCount: true`.
- **Moitié serveur** : route `GET /documents?mission=<id>` → `ctx.ui.documents.list` ; abonnement
  `ui_document_created` / `ui_document_resolved` → `realtime:publish` au propriétaire, pour que la
  liste se mette à jour seule.
- **Moitié navigateur** : liste (titre, heure relative `formatRelativeTime`, badge d'origine),
  compteur `useWidgetCount`, clic → fenêtre/îlot (`openInIsland`) contenant
  `<iframe sandbox="allow-scripts allow-forms" src={uiDocumentUrl(id)}>`, bouton Télécharger.
  Tant que le hook n'existe pas : afficher « Ouvre une conversation » (pas de repli sur l'URL).
- **Convention de titre côté agent** : `nom.ext — description` (ex. `supertest.md — …`). Le widget
  en tire le nom du fichier téléchargé et une icône par extension ; sans extension → `.html`.
  Règle à poser avec `memory_rule_add` (scope global) une fois le plugin installé.
- Tests : logique pure (parse du titre, nom de fichier, tri) en `node --test` ; les routes avec le
  harnais de mission-tags.

### Phase 3 — hook du cœur Timon (dans `~/Workspace/OpenSource/timon`, après `git pull`)
Suivre `AGENTS.md` du dépôt (commits séparés daemon / interface, fragment `changes/`, doc
`public-docs/`, pas de nouvelle dépendance).
1. `app/src/lib/plugin-host/ui-kit.ts` : exporter `useChatMission()` (projection réduite de
   `useChatRail()`), `null` hors d'un chat.
2. `packages/sdk/src/ui.d.ts` : son type ; `contract-surface.json` mis à jour.
3. Doc : ligne dans `public-docs/docs/plugins/ui-kit.md` + § « In the chat's columns » de `widget.md`.
4. Test : le hook renvoie la mission de *son* îlot quand deux chats sont ouverts.
5. Fragment `changes/` (visible pour les auteurs de plugins).
**Ordre recommandé : phase 3 avant la phase 2**, pour que le widget n'ait aucun code d'attente.

### Pré-requis d'accès (avant les phases 2 et 3)
L'agent qui code doit pouvoir écrire dans `~/Workspace/timon-plugins` et/ou
`~/Workspace/OpenSource/timon` : soit lancer la mission avec ce dossier comme `cwd` (agent du
projet concerné), soit ouvrir le dossier à l'agent (« Allow for this agent » / dossiers en plus
sur la page de l'agent).

## Limites connues
- 50 documents par mission, 512 KiB chacun (limites de Timon).
- Durée de vie = celle des pièces jointes de la mission (rétention) ; ensuite « no longer kept ».
- Le `.md` n'est pas stocké en `.md` : c'est une page HTML qui contient l'aperçu et la source. Le
  téléchargement donne le HTML, sauf si l'agent embarque la source brute dans un bloc repérable
  (ex. `<script type="text/markdown" id="source">`), que le widget extrairait → à décider en phase 2.
