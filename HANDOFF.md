# Plugin Timon « conversation-files » — handoff

Objectif : retrouver les fichiers qui n'existent **que dans une conversation** Timon (les documents HTML
qu'un agent montre avec `ui_render`, jamais écrits sur le disque), les ouvrir à part et télécharger leur
source.

Ce fichier fait foi depuis la phase A (2026-11-27). `PLAN.md` reste comme historique de la phase 1 de
conception (2026-11-26) ; là où ils divergent, c'est ce fichier qui a raison.

Le plugin est **pour toute l'instance Timon** : il doit s'installer tel quel ailleurs (aucun chemin, nom,
email ou agent réel dans le paquet).

---

## 1. Périmètre

### v0.1 (phases A, B, C)
1. **Route serveur** `GET /documents?mission=<id>` : les documents d'une mission de l'appelant (phase A).
2. **Mise à jour en direct** : un document montré, répondu ou fermé recharge les listes ouvertes (phase A).
3. **Bouton « Fichiers (N) »** sous les messages **de l'agent**, masqué sans document, qui ouvre la liste
   des documents de **cette** mission ; ouvrir, télécharger (phase B).
4. **Ouverture d'un document** dans un îlot (repli : une fenêtre) avec un iframe en bac à sable (phase B).
5. **Téléchargement** de la source embarquée, sinon du HTML sans le bootstrap de Timon (phase B).
6. **Widget cockpit « Fichiers récents »** : les documents des dernières missions, regroupés par mission,
   recherche par nom (phase C).
7. **Convention de titre** `nom.ext — description` et skill `conversation-files-naming` (phase C).
8. **Langues** : anglais par défaut, `locales/fr.json` complet.

### Hors périmètre (décidé)
- **Aucune modification du cœur de Timon en v0.1** (D1). Le hook `useChatMission()` de PLAN.md (phase 3)
  est reporté : une issue sera ouverte chez ai-timon/timon une fois le plugin testé. Aucun code d'attente
  de ce hook.
- **Pas de remplacement de `chat.document`** (D3) : emplacement unique ; un bug du plugin casserait toutes
  les cartes de documents de toutes les conversations.
- Répondre à un formulaire hors de sa carte : impossible par construction (pas de pont hors de la carte,
  la réponse appartient à la carte). L'îlot sert à **lire**.
- Stockage SQL : aucun (D5).

---

## 2. Décisions de l'utilisateur (2026-11-27)

Elles remplacent une partie de PLAN.md.

- **v0.1 sans aucune modification du cœur.** `useChatMission()` reporté (issue upstream après la recette).
- **Quelle conversation** : l'emplacement `chat.message.action` ; `useChatMessage()` de `@timon/ui` renvoie
  `{ role, eventId, missionId, markdown, html }` (API 15, comme mission-tags). Le bouton « Fichiers (N) »
  sous les messages de l'agent liste les documents de **cette** mission.
- **Widget cockpit « Fichiers récents »** : documents des dernières missions, regroupés par mission. Il n'a
  pas besoin de savoir quelle conversation est ouverte.
- **Pas de remplacement de `chat.document`.**
- **Ouvrir un document** : un îlot (ou une fenêtre) contenant
  `<iframe sandbox="allow-scripts allow-forms" src={uiDocumentUrl(id)}>`. Jamais `allow-same-origin`,
  jamais le HTML injecté dans le DOM du plugin.
- **Télécharger** : `fetch(uiDocumentUrl(id))` avec la session. Si le HTML contient
  `<script type="text/markdown" id="source">`, le fichier est ce contenu brut, nommé d'après le titre
  (`nom.ext — description` → `nom.ext`). Sinon le `.html` reçu, sans le bootstrap injecté quand
  `bridge === 'timon'` (retiré : on l'identifie de façon fiable, voir § 4.6).
- **Instance de dev** : celle de mission-tags (`~/.timon-dev/mission-tags`, daemon 3210, interface 3220,
  `developer.unsignedPlugins: true`). Même compte, mêmes missions. Pas de nouveau port.

---

## 3. Surfaces Timon utilisées (vérifiées 2026-11-27)

Sources : doc locale via `docs_search` / `docs_read` (version installée, **Timon 0.1.10**), le code
installé (`/Applications/Timon.app/Contents/Resources/orchestrator/dist/…`) et le checkout
`~/Workspace/OpenSource/timon` (du 2026-11-16, pour l'interface : `app/src/…`).

| Besoin | Mécanisme | API min. | Doc |
| --- | --- | --- | --- |
| Lister les documents | `ui-documents:read` → `ctx.ui.documents.list({ missionId, limit })` | 9 | /plugins/ui-documents |
| Vérifier la mission de l'appelant | `missions:read` → `ctx.missions.get(id)` (`undefined` = pas à lui) | — | /plugins/missions-control |
| Savoir qu'un document change | `events:subscribe` + `ui-documents:read` → `ui_document_created`, `ui_document_resolved` (**moitié serveur seulement**) | 9 | /plugins/events |
| Prévenir le navigateur | `realtime:publish` → `ctx.realtime.publish(topic, payload, { ownerUserId })` ; navigateur `ctx.realtime.subscribe(topic, fn)` | 4 | /plugins/realtime |
| Bouton sous les messages | slot `chat.message.action` (liste), `useChatMessage()`, `MessageActionButton` ; **aucune permission** | 15 | /plugins/slots, exemple `plugin-message-action` |
| Popover du bouton | `AnchoredPopover` (`open`, `onClose`, `anchorRef`, `placement`, `width`, `maxHeight`, `label`, `sheet`) | 6 | /plugins/ui-kit |
| Ouvrir dans un îlot | `openInIsland({ type: 'conversation-files:<clé>', params }, { edge })` ; type enregistré dans `island.content` ; **`kind` `island` et slot `island.content` à déclarer** | 8 | /plugins/island, exemple `plugin-island` |
| URL du document | `uiDocumentUrl(id)` de `@timon/ui` → `/api/ui/ui-documents/<id>/document` | 9 | /plugins/ui-kit |
| Widget | `kind: "widget"`, slot `cockpit.widget`, `frame: 'none'` + `Tile`, `handle` (API 17, `poignee` avant) | — | /plugins/widget |
| Heure relative | `formatRelativeTime` de `@timon/ui` | 15 | /plugins/ui-kit |
| Traductions | `createTranslator({ en, fr })`, fichiers inlinés par le build | 15 (ICU) | /plugins/ui-kit |
| Skill (phase C) | `skills:write` (**sensible**) → `ctx.skills.put(id, md)` ; l'attacher reste un geste de l'utilisateur. **Non utilisé** (D21) : texte dans le README, `timon skill put` / `timon skill attach` à la main | 10 | /plugins/agents |
| Lien vers une conversation (phase C) | `ctx.navigate('/chat?mission=<id>')` (comme `targetPath` de mission-tags) ; aucune permission | — | ClientContext |

Manifeste actuel (depuis la phase B) : `apiVersion: 15` (le plus bas qui couvre `chat.message.action` et
`useChatMessage`), `kind: ["widget", "island"]`, `client.slots: ["cockpit.widget", "chat.message.action",
"island.content"]` (l'admission d'`island.content` est exacte : un slot `.widget` ne la donne pas), permissions
`ui-documents:read`, `missions:read`, `events:subscribe`, `realtime:publish` (aucune sensible).

---

## 4. Résultats des vérifications de la phase A (2026-11-27)

### 4.1 Forme de `ctx.ui.documents.list({ missionId, limit })`
Code : `dist/plugins/ui-documents-facade.js`, `dist/db.js` (`listUiDocuments`), type
`orchestrator/src/plugins/contract/ui-documents.ts` (checkout).
- Renvoie un tableau de `PluginUiDocument` = `UiDocumentView` sans `reply` :
  `{ id, missionId, title, origin: { kind: 'agent'|'user'|'plugin', id }, bridge: 'timon'|'raw', height,
  expectsReply, status, resolvedBy: { kind, id } | null, resolvedAt: ms | null, project, missionTitle,
  taskId, createdAt: ms, ref? }` ; `reply` seulement sur les documents **créés par ce plugin** (aucun ici).
  **Jamais le HTML.**
- `status` ∈ `shown` (affichage seul), `pending` (attend une réponse), `answered`, `dismissed`. **Il n'existe
  pas de statut « expiré »** : voir D7.
- Tri `created_at DESC`. `limit` borné à 1–500, 100 par défaut. Timon garde au plus 50 documents par
  mission (`MAX_DOCUMENTS_PER_MISSION`), donc la route plafonne à 50.
- Mission invisible ou inconnue → `[]` (pas d'erreur) : la route appelle d'abord `ctx.missions.get` pour
  répondre 404. Module désactivé → `PluginUiDocumentError` code `module_disabled` (la route répond 503).
- `ui-documents:read` : **API 9**.
- Le titre est stocké tel quel (une ligne, ≤ 120 caractères) ; le HTML est passé par `redactText` (secrets du
  coffre masqués) à l'écriture.

### 4.2 Lister les documents de toutes les missions récentes (widget) : OUI, en un appel
- `list({ limit })` **sans** `missionId` → les documents des missions **de l'appelant**
  (`owner_user_id = viewer.id`), filtrés par visibilité, du plus récent au plus ancien, ≤ 500. Chaque
  document porte `missionId` et `missionTitle` : le widget regroupe sans autre lecture.
- Exception : pour un **superadmin**, pas de filtre de propriétaire (`!viewer.isSuperadmin`) → les documents
  de toutes les missions qu'il voit, comptes compris. C'est la vue de Timon lui-même ; la phase C le garde
  (D8) et le dit dans le README.
- Dans un job (hors requête), seulement les missions que le plugin possède : sans objet ici.

### 4.3 Ouvrir un îlot depuis un plugin
- `openInIsland(content, { edge })` de `@timon/ui` (API 8), appelable depuis un bouton d'un slot déclaré
  (`chat.message.action`, `cockpit.widget`). `edge` : `right` (défaut), `left`, `top`, `bottom`, `center`.
  Renvoie `false` si aucun espace n'est prêt ou si l'ouverture est refusée (vue étroite : onglets ; limites
  8 îlots, 12 onglets par îlot, 32 au total) → **message ou repli `Dialog`**.
- Le type `conversation-files:document` s'enregistre par
  `ctx.slots.register({ slot: 'island.content', key: 'document', island: { title, parseParams, params,
  singletonBy: 'id' } }, Composant)` ; le composant lit `useIslandContent()` (`params`, `setTitle`, `close`…).
  Params plats ≤ 1 KiB, identifiants seulement (jamais le titre ni le HTML).
- Exige `kind` `island` + slot `island.content` dans le manifeste (§ 3).

### 4.4 `chat.message.action`
- Slot liste, **aucune permission**, API 15. Composant sans props ; `useChatMessage()` →
  `{ role: 'agent'|'user', eventId | null, missionId, markdown, html }` ou `null` hors du slot.
  `MessageActionButton` : `label` (aussi l'infobulle), `onClick`, `pressed`, `active`, l'icône en enfant.
- `kind: ["widget"]` suffit (mission-tags le fait en production de dev depuis la phase 4).

### 4.5 Événements `ui_document_created` / `ui_document_resolved`
Code : `dist/plugins/ui-document-events.js`.
- **Moitié serveur seulement** (`ctx.events.on`) ; le navigateur ne peut pas s'y abonner (colonne « Browser
  half : no » du catalogue). Il faut `events:subscribe` + `ui-documents:read`.
- Livrés dans **l'identité du propriétaire de la mission** (`todoEventAudience`) quand ce compte peut
  utiliser le plugin ; file sérielle par plugin. Charge : `{ kind, documentId, document (vue projetée),
  creator, origin }` (+ `status` pour `resolved`).
- Mis en place en phase A : `lib/live.js` relaie chaque événement en `ctx.realtime.publish('documents.changed',
  { missionId }, { ownerUserId: ctx.user().id })` (invalidation, pas la donnée) ; le navigateur recharge la
  mission concernée (`ctx.realtime.subscribe('documents.changed', …)`). Timon préfixe le sujet par l'id du
  plugin des deux côtés.

### 4.6 `fetch(uiDocumentUrl(id))` depuis la moitié navigateur : OUI (même origine, session)
- `uiDocumentUrl(id)` = `/api/ui/ui-documents/<id>/document` (`app/src/lib/ui-documents.ts`) : route Next de
  **même origine**, qui relaie le cookie de session au daemon (`proxyUiDocument`). Pas de CORS en jeu. Utiliser
  le `fetch` global (pas `ctx.api`, réservé aux routes du plugin), `credentials: 'same-origin'`.
- Daemon (`dist/plugins-bundled/ui-documents/routes.js`, `GET /api/ui-documents/:id/document`) : 401 sans
  session, 403 pour un jeton de mission ou du daemon, **404** si le document est inconnu ou sa mission
  invisible. En-têtes : CSP `sandbox allow-scripts allow-forms` + `default-src 'none'`, `connect-src 'none'`,
  `frame-ancestors 'self'`, `cross-origin-resource-policy: same-origin`, `cache-control: private, no-store`.
  Une CSP ne s'applique pas à une réponse lue par `fetch` : le texte est lisible.
- Corps : le HTML stocké ; si `bridge === 'timon'`, précédé de `<script>${UI_DOCUMENT_BOOTSTRAP}</script>`
  inséré **juste après le doctype** (BOM et blancs admis avant), sinon en tête (`injectBootstrap`).
  Le bootstrap commence par `(function () {` et contient `appInfo: { name: 'timon-document'`
  (`dist/plugins-bundled/ui-documents/bootstrap.js`, 0.1.10). **Identification fiable** : position exacte
  + premier `</script>` (le bootstrap n'en contient aucun) + présence du marqueur → `stripBootstrap` le retire ;
  tout autre cas est laissé intact. Testé en unitaire ; **pas encore vérifié dans un vrai navigateur**
  (recette RA4 / phase B).
- Hors de la carte, le document n'a **pas de pont** : `timon.ready` ne se résout jamais, la hauteur ne suit
  pas le contenu (l'iframe remplit l'îlot et défile). Un iframe sans attribut `sandbox` resterait quand même
  en bac à sable (CSP du serveur), mais le plugin met toujours l'attribut.

### 4.7 `timon plugin check` : **non exécuté** dans cette session
`sh scripts/dev-install.sh check` → `timon: attempt to write a readonly database` : le CLI ouvre la base de
l'instance de dev, que le bac à sable de la mission interdit d'écrire. Les autres façons de le lancer ont
été refusées (pas d'humain pour valider). Le lancer contre `~/.timon` est exclu (instance principale).
À la place, les règles de `dist/plugins/preship-check.js` ont été relues et appliquées à la main aux fichiers
livrés (`lib/`, `README.md`, `LICENSE`, `package.json`) : `files` présent, `main`/`exports` livrés, aucun
chemin `/Users/…`, aucun `AGENTS.md`/`CLAUDE.md`, aucun email, aucun `localhost:<port>`, aucun fuseau ou
locale en dur, pas de React embarqué, README présent. Attendu : seulement `unsigned` (et `npm-missing` si
npm n'est pas sur le PATH). **À lancer à la recette (RA1.5).**

---

## 5. Modèle de données

**Aucun stockage** (D5) : pas de `storage:sql`, pas de migration. Tout est relu dans Timon à chaque requête
(`ctx.ui.documents`, `ctx.missions`). Le nom de fichier et l'extension sont calculés depuis le titre. Ajouter
un stockage demande une raison écrite dans le journal (ex. préférences du widget — elles peuvent vivre dans
les réglages du widget côté navigateur).

## 6. Routes (sous `/api/plugins/conversation-files/`)

| Méthode et chemin | Requête | Réponse |
| --- | --- | --- |
| `GET /documents` | `?mission=<id>&limit=n` (1–50, défaut 50) | `{ documents: [{ id, title, status, expired, origin: { kind, id }, created_at, updated_at, name, ext }] }`, du plus récent au plus ancien |
| `GET /documents/:id` (phase B) | `id` = UUID (casse indifférente) | `{ document: { …même ligne…, mission_id, mission_title } }` ; 404 id non UUID (Timon n'est pas appelé), inconnu ou d'un autre compte |
| `GET /recent` (phase C) | `?limit=n` (1–500, défaut 200) | `{ documents: [{ …même ligne…, mission_id, mission_title }] }`, du plus récent au plus ancien, toutes missions de l'appelant (D8, D22) |

- `updated_at` = `resolvedAt` si répondu ou fermé, sinon `createdAt` (ms).
- `expired` (D7, D14) : `status === 'pending'`, origine `agent`, et mission dont le `status` est connu et
  différent de `running`.
- `name`, `ext` : `parseTitle(title)` (§ 7). Sans extension : `.html`.
- 401 sans compte (`unauthenticated`) ; 400 mission absente ou mal formée, `limit` invalide
  (`invalid_request`) ; 404 mission invisible ou inconnue (`not_found`) ; 503 documents désactivés
  (`module_disabled`) ; 500 générique, journalisé. Corps d'erreur `{ error: <phrase anglaise>, code }`.
- `GET /recent` : 401, 400 (`limit`), 503 comme les autres ; pas de 404 (aucune mission demandée).

## 7. Convention de titre et nom de fichier (fonctions pures, `src/logic.js`)

- `nom.ext — description` : séparateur = tiret cadratin ou demi-cadratin **entouré de blancs** (un trait
  d'union ne coupe jamais). L'extension = 1 à 10 lettres/chiffres dont au moins une lettre (`v1.2` n'en est
  pas une), mise en minuscules.
- Sans extension : `.html`. Titre vide ou bizarre : `document.html`.
- Nom sûr (`safeBase`) : `< > : " / \ | ? *` et caractères de contrôle → `-` ; blancs fusionnés ; ni point,
  blanc ou tiret en tête ; ni point ni blanc en fin ; noms réservés Windows préfixés `_` ; ≤ 120 caractères
  extension comprise.
- Source embarquée (`extractSource`) : `<script type="text/…" id="source">…</script>`, attributs dans
  n'importe quel ordre, guillemets ou non ; tout type `text/*` sauf `text/javascript` ; un saut de ligne de
  tête et l'indentation avant `</script>` retirés ; `<\/script` rendu en `</script`.
- Téléchargement (`downloadOf(title, html)`) : source embarquée → `nom.ext` du titre (`.md` pour du
  markdown si le titre n'a pas d'extension, `.txt` sinon) ; sinon HTML sans bootstrap → `nom.html`, ou
  `nom.ext.html` si le titre annonçait un autre format sans fournir la source.
- Le build copie `src/logic.js` dans `lib/logic.js` (moitié serveur) et l'inline dans `lib/client.js`.

---

## 8. Exécution autonome (repris de mission-tags, § 7)

- **Une phase = une tâche Kanban = une mission neuve.** Aucune question à l'utilisateur : un doute se
  tranche seul (option la plus prudente et la plus réversible), consignée dans le Journal des décisions.
- **Garde-fou en début de phase B et C** : la phase précédente est mergée dans `main` (son commit est dans
  `git log main`, Progression la marque faite). Sinon ne rien coder : `kanban_mark_as_failed` « phase N-1 pas
  encore mergée dans main ».
- **En fin de phase** : Progression (fait, hashes, décisions, restes), Cahier de recette (étapes numérotées
  + résultat attendu ; ce que les tests prouvent déjà), commit, `kanban_mark_as_done`.
- **Blocage réel** : consigner, `kanban_mark_as_failed` avec la raison. Pas de contournement (autre profil,
  config de prod, instance principale).
- **La phase C** finit par `timon notify report` : prêt à tester, voir le cahier de recette.
- **Instance de dev** : celle de mission-tags. Ne jamais lancer de daemon depuis une mission (processus sans
  fin) : l'utilisateur lance `sh ../mission-tags/scripts/dev-instance.sh start`. **Ne jamais toucher la Timon
  principale** (port 3010/3110, `~/.timon`). Ne jamais modifier `../mission-tags`.
- Node : `export PATH="$HOME/.asdf/shims:$PATH"`. Dans une mission, `npm test` et `npm run build` passent ;
  `node …` directement a été refusé par le classifieur (pas d'humain) : passer par les scripts npm.
- Commits Conventional Commits, sans attribution. GPG échoue dans le bac à sable :
  `git -c commit.gpgsign=false commit …`, et le dire.
- Règles UI (apprises sur mission-tags) : composants du kit Timon, jetons de thème en styles inline,
  **aucune classe Tailwind** (non compilée pour un plugin), **aucun composant à portail (DropdownMenu, Select,
  Dialog…) dans un `AnchoredPopover`** (D19 de mission-tags : le menu ne s'ouvrait pas).
- Chaque bug corrigé reçoit un test de régression (date + ce qui cassait en commentaire).

---

## 9. Phase B — bouton « Fichiers » et ouverture/téléchargement (faite le 2026-11-27, voir Progression et D14–D20)

Modèle : Sonnet suffit (tout est cadré ici) ; un comportement de Timon inexpliqué → échec « à relancer sur
Opus ».

1. **Manifeste** : `kind: ["widget", "island"]`, `client.slots: ["cockpit.widget", "chat.message.action",
   "island.content"]`, API 15 inchangée. Mettre à jour `test/package.test.mjs`.
2. **Route** `GET /documents/:id` → `ctx.ui.documents.get(id)` ; 404 si `undefined` ou id non UUID ; même
   ligne que `/documents` + `mission_id`, `mission_title`. Sert à l'îlot (titre, statut) sans relire toute la
   mission. Tests : forme, 404 autre compte, 401.
3. **Statut « expiré »** (D7) : ajouter `expired: boolean` aux lignes des deux routes : `status === 'pending'`
   **et** la mission n'est plus en cours (`ctx.missions.get(id).status` hors des statuts actifs ; relever les
   valeurs réelles dans `/plugins/missions-control` avant de coder, et les tester). Libellés : `answered` →
   « répondu », `pending` → « en attente », `pending` + `expired` → « expiré », `dismissed` → « fermé »,
   `shown` → rien.
4. **Bouton** (remplace le rendu provisoire de `FilesButton`) : `MessageActionButton` libellé
   `Fichiers (N)` (`chat.files`), icône fichier 16 px, **sous les messages de l'agent seulement**, **masqué
   quand la mission n'a aucun document**, `pressed`/`aria-expanded` quand ouvert. Le cache partagé
   `createMissionDocuments` reste (une requête par mission quel que soit le nombre de messages).
5. **Popover** : `AnchoredPopover` `width: 240`, `placement: 'below'`, `maxHeight: 360`, `label` « Fichiers de
   la conversation », `sheet: true`. Une ligne par document : icône selon `ext` (md, html, csv/json, txt,
   autre ; SVG maison), `name` (ellipsis, `title` = titre complet), heure relative (`formatRelativeTime(created_at)`),
   badge de statut (§ 3). Ligne = `button` (Entrée/Espace) qui ouvre ; à droite un bouton icône
   « Télécharger » (`aria-label` « Télécharger <name> », focusable, infobulle). Liste vide impossible (bouton
   masqué) ; erreur réseau → « Indisponible ». **Aucun DropdownMenu, Tooltip à portail, Dialog ni Select dans
   le popover** : infobulles par `title`. Échap ferme (géré par le popover).
6. **Îlot** : `ctx.slots.register({ slot: 'island.content', key: 'document', island: { title: t('island.title'),
   parseParams: ({ id }) => UUID ? { id } : null, params: { id: { type: 'string', required: true,
   maxLength: 36 } }, singletonBy: 'id', minWidth: 320, minHeight: 240 } }, DocumentIsland)`. Le composant
   lit `useIslandContent()`, charge `GET /documents/:id`, `setTitle(name)`, et rend un en-tête (nom, statut,
   bouton Télécharger) puis
   `h('iframe', { sandbox: 'allow-scripts allow-forms', src: uiDocumentUrl(id), title: name, referrerPolicy:
   'no-referrer', style: { border: 0, width: '100%', flex: 1 } })`. **Jamais `allow-same-origin`, jamais
   `srcdoc`, jamais `dangerouslySetInnerHTML`.** Document disparu (404) → message « Ce document n'est plus
   conservé ». Clic sur une ligne : `openInIsland({ type: \`${ctx.id}:document\`, params: { id } }, { edge:
   'right' })` ; `false` → repli `Dialog` du kit **ouvert après la fermeture du popover** (pas dans le
   popover) contenant le même composant d'iframe.
7. **Téléchargement** : `const res = await fetch(uiDocumentUrl(id), { credentials: 'same-origin', cache:
   'no-store' })` ; `!res.ok` → message ; sinon `downloadOf(title, await res.text())` → `Blob` (`type`) +
   `URL.createObjectURL` + `<a download={fileName}>` cliqué puis révoqué. Aucun HTML n'entre dans le DOM du
   plugin.
8. **Compteur en direct** : déjà branché (`documents.changed` → `docs.refresh(missionId)`). Ajouter un
   anti-rebond de 150 ms par mission.
9. **Tests** (doublures du kit de `test/client-load.test.mjs`, React à état si besoin comme
   `settings-popover.test.mjs` de mission-tags) : bouton absent sous un message utilisateur, absent à 0
   document, `Fichiers (2)` à 2 ; popover : une ligne et un bouton Télécharger par document, labels aria ;
   **aucun DropdownMenu/Dialog/Select/AnchoredPopover sous l'AnchoredPopover** ; l'îlot rend un `iframe`
   dont `sandbox === 'allow-scripts allow-forms'` (et qui ne contient jamais `allow-same-origin`), `src` =
   `uiDocumentUrl(id)`, sans `srcdoc` ; `parseParams` refuse un id non UUID ; téléchargement avec un `fetch`
   doublé : source markdown → `supertest.md`, sinon HTML sans bootstrap ; route `/documents/:id` et
   `expired`. Clés en/fr (fr complet).
10. **Recette** à ajouter : RB1… (bouton, popover, îlot, téléchargement `.md` et `.html`, compteur qui monte
    quand l'agent montre un nouveau document, thème sombre, clavier, vue étroite → repli fenêtre).

## 10. Phase C — widget « Fichiers récents », skill, README, recette (faite le 2026-11-27, voir Progression et D21–D27)

Modèle : Sonnet.

1. **Route** `GET /recent?limit=n` (1–500, défaut 200) → `ctx.ui.documents.list({ limit })` (§ 4.2), lignes
   de `/documents` + `mission_id`, `mission_title`, regroupées côté navigateur. Superadmin : vue de Timon
   (D8), dit dans le README. Tests : isolation A/B (A ne voit jamais un document de B), forme, 401.
2. **Widget** (remplace `RecentFilesWidget`) : `Tile` `frame: 'none'`, tient dans 240 px (colonne du chat
   comprise). En-tête : bouton rafraîchir + `handle`. Champ de recherche compact (nom de fichier et titre,
   insensible à la casse et aux accents, Échap vide). Groupes par mission, missions triées par leur document
   le plus récent : titre de la mission (cliquable : `navigate` vers la conversation), puis ses fichiers
   (mêmes lignes que le popover de la phase B : icône, nom, heure, statut, Télécharger ; clic = îlot).
   Compteur d'onglet `useWidgetCount` (API 19 → **ne pas** l'utiliser tant que l'API reste 15, ou monter l'API
   et le consigner). État vide : « Aucun fichier dans vos conversations récentes. » ; erreur : « Indisponible ».
   Mise à jour : `documents.changed` → recharger `/recent` (anti-rebond 150 ms).
3. **Skill `conversation-files-naming`** : titre `nom.ext — description` ; pour un `.md`, la source brute dans
   `<script type="text/markdown" id="source">…</script>` (échapper `</script` en `<\/script`), l'aperçu HTML
   à côté. **Décision par défaut (D9)** : ne pas demander `skills:write` (sensible) pour une convention de
   nommage ; publier le texte de la skill dans le README (section « For your agents ») avec la commande
   pour la créer à la main (`timon skill put …` / page Capabilities). Si la tâche juge `skills:write`
   indispensable, l'écrire dans le journal avec la raison.
4. **README** complet (widget, bouton, îlot, téléchargement, permissions, routes, skill, superadmin, limites :
   50 documents par mission, 512 KiB, durée de vie = rétention des pièces jointes).
5. **Cahier de recette final** (étapes numérotées, résultat attendu, sur l'instance de dev de mission-tags,
   http://127.0.0.1:3220) ; ce que les tests prouvent déjà.
6. `sh scripts/dev-install.sh check` (ou `timon plugin check .` contre l'instance de dev) → seulement
   `unsigned` / `npm-missing`. `timon notify report`.

---

## Progression

- **Phase 1 de conception (faite, 2026-11-26)** : `PLAN.md`, vérifications dans le code de Timon.
- **Phase A (faite, 2026-11-27, branche `timon/task/890ca4a4-…`, commit `4e127a2` + ce commit de doc)** :
  - `package.json` (manifeste § 3), `lib/index.js` (`apply`), `lib/routes.js` (`GET /documents`),
    `lib/live.js` (événements → `realtime`), `src/logic.js` → `lib/logic.js` (fonctions pures, § 7),
    `src/client.js` → `lib/client.js` (rendu provisoire : bouton « Fichiers (N) » sans popover, masqué à 0,
    agent seulement ; widget « Fichiers récents » qui annonce la suite), `scripts/build.mjs` (copie de
    mission-tags + sortie `lib/logic.js`), `locales/en.json` + `fr.json`, `scripts/dev-install.sh`, README.
  - Tests : **47/47 verts** (`npm test`) : route (forme, isolation A/B, 404, 401, 400, plafond 50, 503, 500
    sans détail), relais temps réel, logique pure (titres `supertest.md — …`, `rapport — …`, caractères
    interdits, noms réservés, source markdown présente/absente/exécutable, bootstrap retiré ou laissé),
    chargement du client (src et lib) à travers des doublures du kit, une requête par mission, build à jour,
    fr complet, manifeste, script de dev (refus de `~/.timon`, d'un lien vers lui, de `..`, des ports
    3010/3110 ; ne lance jamais de daemon).
  - **Non fait** : `timon plugin check` (§ 4.7, bac à sable) ; aucun rendu dans un vrai navigateur.
  - Commits non signés (`gpg: … Pas d'agent en cours d'exécution`) : `-c commit.gpgsign=false`.
- **Phase B (faite, 2026-11-27, branche `timon/task/4403e811-…`, commit `430cb67` + ce commit de doc, non signés : GPG
  indisponible dans le bac à sable, `-c commit.gpgsign=false`)** :
  - Manifeste : `kind: ["widget", "island"]`, slot `island.content` ; API 15, permissions inchangées.
  - Route `GET /documents/:id` et champ `expired` sur les deux routes (`lib/routes.js`, `src/logic.js` :
    `isExpired`, `statusKey`, `iconKindOf`, `isDocumentId`, `parseDocumentParams`).
  - `src/client.js` : bouton `MessageActionButton` « Fichiers (N) » (agent seulement, masqué à 0,
    `pressed` quand ouvert) ; `AnchoredPopover` 240 × 360, `below`, `sheet`, une ligne-bouton par document
    (icône selon l'extension, nom en ellipsis avec le titre complet en `title`, heure relative, badge de statut)
    et un bouton « Télécharger <nom> » ; rechargement de la liste à l'ouverture ; « Indisponible » si la
    requête échoue (la liste précédente reste) ; îlot `conversation-files:document` (`DocumentIsland` →
    `DocumentView` : en-tête nom, statut, Télécharger, puis l'iframe) ; repli `Dialog` ouvert au tick suivant
    la fermeture du popover, hors de lui ; téléchargement `fetch` → `downloadOf` → `Blob` → lien temporaire
    (révoqué 10 s après) ; anti-rebond 150 ms par mission sur `documents.changed`, qui rafraîchit aussi le
    statut d'un îlot ouvert.
  - Bug trouvé en écrivant la phase (test de régression daté) : N boutons montés ensemble faisaient 2
    requêtes ; `load` (rejoint la requête en cours) est séparé de `refresh` (en relance une après).
  - Locales : `files.*`, `status.*`, `island.*` en anglais et en français.
  - Tests : **90/90 verts** (`npm test`) : `test/document-route.test.mjs` (forme, 404 autre compte, id
    malformé sans appel à Timon, 401, 503, `expired` sur les vrais statuts `running`/`completed`/`failed`/
    `terminated`), `test/files-ui.test.mjs` sur un double React à état (`test/ui-runtime.mjs`, repris de
    mission-tags) : bouton absent sous un message utilisateur / à 0, `Fichiers (2)`, popover (props, une ligne
    et un Télécharger par document, labels aria), **aucun composant à portail sous l'AnchoredPopover** (dans
    chaque état), îlot à `edge: 'right'`, repli fenêtre hors du popover, iframe `sandbox ===
    'allow-scripts allow-forms'`, `src = uiDocumentUrl(id)`, ni `srcdoc` ni `dangerouslySetInnerHTML`,
    interdits absents du code (`allow-same-origin`, `innerHTML`, `DOMParser`…), `parseParams`, téléchargement
    (`supertest.md` = source markdown, `rapport.html` sans bootstrap, contenu lu dans le Blob), aucun HTML
    téléchargé dans l'arbre, compteur en direct avec anti-rebond ; logique pure.
  - **Non vérifié** : aucun rendu dans un vrai navigateur (pas d'instance de dev lancée depuis une mission) :
    apparence du popover et de l'îlot, thème sombre, `DialogContent` dimensionné par `style`, retrait du
    bootstrap sur une vraie réponse de Timon, retour `false` d'`openInIsland` en vue étroite. Tout est dans
    la recette RB. `timon plugin check` toujours non lancé (§ 4.7).
  - Reste : phase C.
- **Phase C (faite, 2026-11-27, branche `timon/task/bc2b6ca4-…`, commit `c7d8b06` (code) + le commit de
  doc qui porte ce texte, non signés : GPG indisponible dans le bac à sable, `-c commit.gpgsign=false`)** :
  - Manifeste inchangé : API 15, `kind: ["widget", "island"]`, mêmes trois slots, **mêmes quatre permissions**
    (aucune sensible : pas de `skills:write`, D21).
  - Route `GET /recent?limit=n` (1–500, défaut 200) dans `lib/routes.js` : un `ctx.ui.documents.list({ limit })`,
    lignes de `/documents` + `mission_id`, `mission_title`, du plus récent au plus ancien ; la mission n'est
    relue que si elle porte un document `pending` d'un agent (D22).
  - `src/logic.js` : `foldText` (casse, accents, blancs), `filterDocuments` (nom ou titre), `groupByMission`
    (mission au document le plus récent d'abord), `conversationPath`.
  - `src/client.js` : widget `RecentFilesWidget` (`Tile` sans cadre ; en-tête : bouton Rafraîchir + `handle`
    / `poignee` ; recherche `Input` du kit, Échap vide ; groupes `section` par mission, titre-bouton →
    `ctx.navigate('/chat?mission=…')`, puis les **mêmes `DocumentRow`** que le popover ; « Chargement… »,
    « Aucun fichier dans vos conversations récentes. », « Aucun fichier ne correspond à « … ». »,
    « Indisponible » en gardant la liste ; rechargement sur `documents.changed`, une fois par rafale,
    toutes missions confondues). Refactor de la phase B : `useDocumentActions` (îlot à droite, repli fenêtre
    au tick suivant, téléchargement, message d'échec) et `DocumentWindow` (le `Dialog`) partagés par le
    bouton et le widget (D24). Aucun `useWidgetCount` (D23).
  - Locales : `widget.*` complétées en/fr, `widget.soon` retirée.
  - README complet (ce que fait le plugin, convention de titre, **texte de la skill
    `conversation-files-naming` à coller** avec les commandes, permissions et raisons, superadmin, limites,
    routes, installation, développement).
  - Tests : **120/120 verts** (`npm test`) : `test/recent-route.test.mjs` (forme, isolation A/B, une mission
    lue seulement pour un `pending` d'agent, statut illisible → non expiré + journalisé, 401 sans appel à
    Timon, `limit` 1–500 / 400, 503), `test/recent-logic.test.mjs`, `test/widget-ui.test.mjs` (src et lib :
    groupes et ordre, une seule requête, en-tête avec `handle` et Rafraîchir, lien vers la conversation,
    recherche nom/titre sans casse ni accents, Échap, îlot à droite, repli fenêtre avec iframe
    `allow-scripts allow-forms` sur `uiDocumentUrl`, aucun portail sous un popover, téléchargement par le
    téléchargeur partagé sans HTML dans l'arbre, états vide/chargement/indisponible, rechargement en direct
    anti-rebondi, aucune largeur fixe > 240 px et noms en ellipsis), `test/readme.test.mjs` (la skill du
    README est un SKILL.md valide dont les exemples donnent bien `supertest.md`, `report.html`,
    `orders.csv.html` ; chaque permission expliquée ; superadmin et limites présents) ; tests des phases A et
    B toujours verts (le widget de chargement remplace le provisoire dans `client-load.test.mjs`).
  - **Non fait** : `sh scripts/dev-install.sh check` refusé par le bac à sable de la mission (comme en A et
    B, § 4.7) ; règles de `preship-check` réappliquées à la main aux fichiers livrés (aucun chemin
    `/Users/…`, email, `localhost:<port>`, `127.0.0.1`, AGENTS/CLAUDE.md, fuseau ou locale en dur). Aucun
    rendu dans un vrai navigateur : tout est dans la recette RC. `timon notify report` envoyé en fin de
    phase.
  - Reste : la recette (RA, RB, RC) par l'utilisateur, puis l'issue upstream `useChatMission()` (D1).

## Journal des décisions

- **D1 — 2026-11-27, utilisateur — v0.1 sans modification du cœur.** `useChatMission()` reporté ; issue
  upstream après la recette.
- **D2 — 2026-11-27, utilisateur — la conversation vient de `chat.message.action`** (`useChatMessage().missionId`).
- **D3 — 2026-11-27, utilisateur — pas de remplacement de `chat.document`** (emplacement unique).
- **D4 — 2026-11-27, utilisateur — iframe `sandbox="allow-scripts allow-forms"` sur `uiDocumentUrl(id)`**,
  jamais `allow-same-origin`, jamais le HTML dans le DOM du plugin.
- **D5 — 2026-11-27, phase A — aucun stockage.** Tout se relit dans Timon ; rien à migrer, rien à
  exporter, pas de donnée à isoler entre comptes côté plugin.
- **D6 — 2026-11-27, phase A — `missions:read` gardé.** `ctx.ui.documents.list` répond `[]` pour une
  mission invisible : sans `ctx.missions.get`, la route ne distinguerait pas « pas à vous » (404) de « aucun
  document ». Sert aussi au statut « expiré » (D7). Le plugin ne lit ni prompt, ni résumé, ni conversation.
- **D7 — 2026-11-27, phase A — « expiré » n'est pas un statut de Timon.** Timon a `shown`, `pending`,
  `answered`, `dismissed` ; la carte de Timon sait si une réponse serait encore transmise
  (`replyDeliverable` : agent encore à l'écoute), mais ce n'est pas exposé au SDK. Retenu pour la phase B :
  « expiré » = `pending` sur une mission terminée (`ctx.missions.get().status`), approximation prudente
  (une mission en cours mais qui n'écoute plus reste « en attente »). Un document purgé par la rétention
  disparaît de la liste (rien à afficher).
- **D8 — 2026-11-27, phase A — widget : un seul `list({ limit })`.** Il couvre les missions de l'appelant ;
  pour un superadmin, Timon ne filtre pas par propriétaire : le widget montre ce que Timon lui montre déjà.
  Écarté : une requête par mission (N appels, et `ctx.missions.list` a le même comportement superadmin).
- **D9 — 2026-11-27, phase A — skill de nommage sans `skills:write` par défaut** (permission sensible pour
  un texte que l'utilisateur peut coller). À revoir en phase C avec une raison écrite.
- **D10 — 2026-11-27, phase A — bootstrap retiré au téléchargement.** Reconnu à sa place exacte (après le
  doctype ou en tête) avec le marqueur `appInfo: { name: 'timon-document'` ; sinon le HTML est rendu tel
  quel. Si une version de Timon change le bootstrap, le téléchargement garde le script (inoffensif hors
  de Timon) : le test unitaire et la recette RB le diront.
- **D11 — 2026-11-27, phase A — invalidation temps réel `documents.changed` `{ missionId }`.** Les événements
  de documents sont réservés à la moitié serveur ; le relais n'envoie que l'id de mission, au propriétaire
  (identité de l'événement). Un événement hors identité (job) n'envoie rien.
- **D12 — 2026-11-27, phase A — `apiVersion: 15`.** Plus bas niveau couvrant `chat.message.action`,
  `useChatMessage`, `formatRelativeTime` et ICU ; `ui-documents:read` (9), `openInIsland` (8),
  `realtime` (4) sont dessous. `useWidgetCount` (19) exclu tant qu'on reste à 15.
- **D13 — 2026-11-27, phase A — `lib/logic.js` généré** par le build depuis `src/logic.js` (seul `lib/` est
  livré) ; un test échoue s'il est périmé, comme `lib/client.js`.
- **D14 — 2026-11-27, phase B — statuts de mission réels et « expiré ».** Relevé dans Timon : un
  `missions.status` vaut `running`, `completed`, `failed` ou `terminated` ; Timon ne livre une réponse
  tardive que si la mission est `running` (`late-delivery.ts`, `agentStillListening`). Donc « expiré » =
  `pending` + origine `agent` + statut connu ≠ `running`. Un formulaire d'un **plugin** n'expire pas (le
  plugin reçoit la réponse quoi qu'il arrive à la mission) ; un statut absent ne dit rien (pas expiré).
  La tâche close d'une mission encore `running` n'est pas vue (approximation de D7 conservée).
- **D15 — 2026-11-27, phase B — `GET /documents/:id` relit la mission.** `ctx.ui.documents.get` borne déjà
  par l'appelant ; la mission est relue pour son statut (`expired`) et sert de seconde barrière (404 si elle
  n'est pas visible). Un id non UUID répond 404 sans appeler Timon (pas 400 : l'îlot traite les deux comme
  « document plus conservé »).
- **D16 — 2026-11-27, phase B — repli fenêtre au tick suivant.** `openInIsland` renvoie `false` → le
  popover se ferme, puis `setTimeout(0)` ouvre le `Dialog` (rendu à côté du bouton, jamais dans le popover).
  Le `Dialog` reste monté tant qu'il est ouvert, même si la liste se vide entre-temps.
- **D17 — 2026-11-27, phase B — `pressed` sans `aria-expanded`.** `MessageActionButton` ne transmet que
  `label`, `onClick`, `pressed` (→ `aria-pressed`), `active` (code de Timon, `message-actions.tsx`) : l'état
  ouvert est dit par `aria-pressed`. Pas d'enveloppe maison autour du bouton pour garder l'aspect de Timon.
- **D18 — 2026-11-27, phase B — `load` / `refresh`.** Le montage rejoint une requête en cours (`load`) ;
  un signal ou l'ouverture du popover (`refresh`) en relance une après, car le changement signalé peut être
  postérieur à la réponse en cours. L'ouverture du popover recharge toujours la liste (statuts frais).
- **D19 — 2026-11-27, phase B — téléchargement : lien révoqué après 10 s.** Révoquer l'URL du Blob tout de
  suite après `click()` peut annuler le téléchargement dans certains navigateurs. Le texte ne passe jamais
  par le DOM : `Blob` → `URL.createObjectURL` → `<a download>` caché, retiré aussitôt.
- **D20 — 2026-11-27, phase B — l'îlot ne recharge pas l'iframe sur `documents.changed`.** Il relit la
  ligne (statut, badge) ; le HTML d'un document ne change pas après sa création.
- **D21 — 2026-11-27, phase C — pas de `skills:write` ; la skill est dans le README (D9 confirmé).** Raison :
  une permission sensible (écrire une skill visible par tous les agents) pour un texte de convention que
  l'utilisateur colle une fois ; l'attacher resterait de toute façon son geste ; un plugin qui réécrit une
  skill à chaque chargement écraserait ses retouches. Le README donne le `SKILL.md` complet et
  `timon skill put conversation-files-naming --file SKILL.md` + `timon skill attach … --scope global`
  (ou la page Capabilities). Un test vérifie que les exemples de la skill donnent bien les noms annoncés.
- **D22 — 2026-11-27, phase C — `/recent` ne relit que les missions qui comptent pour `expired`.** Le statut
  d'une mission ne change la ligne que pour un document `pending` d'un agent (D14) : seules ces missions
  sont lues (`ctx.missions.get`, en parallèle) ; les autres n'ont besoin de rien (`mission_title` vient du
  document). Une lecture qui échoue → pas « expiré », erreur journalisée, la route répond quand même.
  Défaut 200 (assez pour quelques dizaines de conversations), plafond 500 = celui de Timon.
- **D23 — 2026-11-27, phase C — API 15 gardée, sans `useWidgetCount`** (API 19). Le compteur d'onglet ne
  vaut pas de couper les Timon 15–18 ; à reprendre si l'API minimale monte un jour.
- **D24 — 2026-11-27, phase C — un seul chemin d'ouverture et de téléchargement.** `useDocumentActions`
  (îlot `edge: 'right'`, repli `DocumentWindow` au tick suivant, téléchargeur `createDownloader`, message
  d'échec) et `DocumentRow` servent le popover et le widget. Le widget n'a pas de popover : la fenêtre s'y
  rend dans la `Tile`, jamais sous un `AnchoredPopover`.
- **D25 — 2026-11-27, phase C — rechargement du widget.** `documents.changed` → un anti-rebond **global**
  (150 ms) : une rafale sur plusieurs missions = un seul `GET /recent`. La recherche filtre côté navigateur
  (aucune requête). Une réponse tardive d'un ancien chargement est ignorée (compteur). Un échec garde la
  liste précédente sous « Indisponible ».
- **D26 — 2026-11-27, phase C — recherche et lien.** Champ visible dès qu'il y a un fichier ; Échap le vide
  et n'est retenu (preventDefault) que s'il y avait du texte, sinon il reste à Timon (fermer un îlot…).
  Titre de mission absent → « Conversation sans titre ». Le titre d'un groupe est un bouton qui mène à
  `/chat?mission=<id>` par `ctx.navigate`, comme mission-tags.
- **D27 — 2026-11-27, phase C — 240 px.** Aucune largeur fixe au-delà de 240 px hors de la fenêtre ;
  noms de fichier et titres de mission en ellipsis (`minWidth: 0`) ; champ de recherche `minWidth: 0`.
  Vérifié par un test sur l'arbre rendu ; l'aspect réel reste à voir en recette (RC4).

## Cahier de recette

### Prérequis (toutes phases)
- Instance de dev de mission-tags, **pas la Timon principale** : dans un terminal à part,
  `sh ~/Workspace/timon-plugins/mission-tags/scripts/dev-instance.sh start` (Ctrl-C l'arrête ; s'il sort en
  75 après une mise à jour de Timon : `… dev-instance.sh approve`, puis `start`). Interface :
  **http://127.0.0.1:3220**.
- Compte : celui que vous avez créé sur cette instance pour mission-tags (identifiants choisis par vous à
  sa recette R1.3, jamais consignés). Aucun compte n'est créé par ce plugin.
- Node : `export PATH="$HOME/.asdf/shims:$PATH"` dans le terminal.
- Une conversation où l'agent a montré des documents : dans le chat de l'instance de dev, demander à un agent
  « Montre-moi avec ui_render un document titré `supertest.md — plan de test` contenant un aperçu et la source
  dans `<script type="text/markdown" id="source">`, puis un second titré `rapport — synthèse` ».

### Phase A — ce que les tests automatiques prouvent déjà (pas à refaire à la main)
Forme de `GET /documents`, tri, `name`/`ext` tirés du titre, HTML jamais renvoyé, un compte ne voit jamais
les documents d'un autre (404), 401 sans compte, 400, plafond 50, 503 module désactivé ; relais
`documents.changed` au seul propriétaire ; parse des titres, noms sûrs, extraction de la source, retrait du
bootstrap ; le client se charge et rend ses deux emplacements ; le script de dev refuse l'instance principale.

### Phase A — à vérifier à la main
- **RA1. Installer.**
  1. Après le merge, depuis `~/Workspace/timon-plugins/conversation-files` (pas depuis un worktree : l'instance
     garde un lien vers le dossier installé) : `sh scripts/dev-install.sh` → `timon plugin add` réussit ; la
     feuille d'installation liste `ui-documents:read`, `missions:read`, `events:subscribe`, `realtime:publish`,
     aucune sensible.
  2. `TIMON_HOME=~/.timon-dev/mission-tags TIMON_API=http://127.0.0.1:3210 timon plugin list` →
     `conversation-files` est `active`.
  3. Le daemon de dev affiche `[plugins] conversation-files@0.1.0 actif` (ou équivalent), sans erreur.
  4. `sh scripts/dev-install.sh check` → seulement `unsigned` (et `npm-missing` si npm manque) ; « 0 error(s) ».
- **RA2. Bouton provisoire.** Ouvrir la conversation des prérequis : sous chaque message **de l'agent**, une
  icône fichier dont l'infobulle dit « Fichiers (2) » ; rien sous vos propres messages ; rien dans une
  conversation sans document. Le clic ne fait rien encore (phase B).
- **RA3. Compteur en direct.** Conversation ouverte, demander à l'agent un troisième document → l'infobulle
  passe à « Fichiers (3) » sans recharger la page.
- **RA4. Route.** Dans le navigateur connecté, ouvrir
  `http://127.0.0.1:3220/api/plugins/conversation-files/documents?mission=<id de la mission>` (l'id est dans
  l'URL du chat, `?mission=…`) → JSON `{ documents: [...] }` avec `name: "supertest.md"`, `ext: "md"` et
  `name: "rapport.html"`. Un id inventé → 404.
- **RA5. Widget.** Remplacé par RC2–RC12 (le widget provisoire n'existe plus depuis la phase C).

### Phase B — ce que les tests automatiques prouvent déjà (pas à refaire à la main)
`GET /documents/:id` (forme, casse de l'id, 404 autre compte / inconnu / malformé, 401, 503) ; `expired`
selon les vrais statuts de mission et jamais pour un formulaire de plugin ; le bouton absent sous vos messages
et à 0 document, « Fichiers (2) » à 2, une seule requête par mission ; le popover (largeur, hauteur, placement,
`sheet`, libellé, une ligne et un « Télécharger <nom> » par document, infobulles par `title`, badge) ;
**aucun composant à portail sous le popover** ; ouverture en îlot à droite ; repli fenêtre hors du popover ;
l'iframe `sandbox="allow-scripts allow-forms"` sur `uiDocumentUrl(id)`, sans `srcdoc` ni
`dangerouslySetInnerHTML` ; `parseParams` refuse ce qui n'est pas un UUID ; le fichier téléchargé
(`supertest.md` = la source markdown, `rapport.html` sans le bootstrap) ; anti-rebond du compteur. Ce que les
doublures ne savent pas dire : le rendu réel, le comportement de Timon autour (portails, îlots, vue étroite).

### Phase B — à vérifier à la main
Prérequis communs ci-dessus (instance de dev lancée, conversation avec `supertest.md — plan de test` et
`rapport — synthèse`).
- **RB1. Mettre à jour le plugin.** Après le merge, depuis `~/Workspace/timon-plugins/conversation-files` :
  `export PATH="$HOME/.asdf/shims:$PATH"` puis `sh scripts/dev-install.sh`.
  1. La feuille d'installation liste les **mêmes quatre permissions** qu'en phase A, aucune sensible, et le
     type `island` en plus de `widget`. (Si `plugin add` répond que le plugin est déjà installé : arrêter
     l'instance de dev par Ctrl-C, la relancer avec `dev-instance.sh start`, recharger la page.)
  2. `sh scripts/dev-install.sh check` → seulement `unsigned` (et `npm-missing` si npm manque), « 0 error(s) ».
- **RB2. Bouton.** Ouvrir la conversation des prérequis (http://127.0.0.1:3220).
  1. Sous chaque message **de l'agent** : une icône fichier ; au survol, l'infobulle « Fichiers (2) ».
  2. Sous vos messages : rien. Dans une conversation sans document : rien.
- **RB3. Popover.** Cliquer l'icône.
  1. Un panneau de 240 px s'ouvre sous le bouton, titré pour les lecteurs d'écran « Fichiers de la
     conversation » ; le bouton reste enfoncé.
  2. Deux lignes, la plus récente en haut : `rapport.html` (icône `</>`) puis `supertest.md` (icône M↓),
     chacune avec « il y a N min » ; survol d'un nom → titre complet en infobulle native.
  3. À droite de chaque ligne, une flèche ; son infobulle dit « Télécharger supertest.md ».
  4. Échap ferme le panneau et rend le focus au bouton ; un clic à côté le ferme aussi ; un second clic sur
     le bouton le ferme.
- **RB4. Îlot.** Rouvrir le panneau, cliquer `supertest.md`.
  1. Le panneau se ferme ; un îlot s'ouvre à droite, onglet nommé « supertest.md » ; en-tête : icône, nom,
     flèche Télécharger ; dessous, l'aperçu du document qui remplit l'îlot et défile.
  2. Cliquer à nouveau `supertest.md` dans le panneau → le même onglet est réactivé (pas de doublon).
  3. Outils de développement → l'élément `iframe` porte `sandbox="allow-scripts allow-forms"` et
     `src="/api/ui/ui-documents/<id>/document"`, sans `srcdoc`. La console n'a aucune erreur du plugin.
- **RB5. Télécharger `.md`.** Dans le panneau, flèche de `supertest.md` → un fichier **`supertest.md`** arrive
  dans Téléchargements ; il contient le markdown brut de `<script type="text/markdown" id="source">`, pas de
  HTML.
- **RB6. Télécharger `.html`.** Flèche de `rapport.html` (dans le panneau, ou dans l'en-tête de son îlot) →
  **`rapport.html`** ; ouvert dans un éditeur, il commence par le HTML de l'agent : **aucun**
  `<script>(function () {` contenant `timon-document` en tête. (S'il y est encore, Timon a changé son
  bootstrap : le noter, D10.)
- **RB7. Compteur en direct.** Conversation ouverte, demander à l'agent un troisième document titré
  `donnees.csv — export` → sans recharger, l'infobulle passe à « Fichiers (3) » en moins d'une seconde ; le
  panneau rouvert montre `donnees.csv` avec l'icône tableau en premier.
- **RB8. Statuts.** Demander à l'agent un document avec `reply: true` (un formulaire) titré
  `choix — option` : badge « en attente ». Répondre dans la carte du chat → badge « répondu ». Un second
  formulaire, puis arrêter la mission (bouton Stop) sans répondre → badge « expiré ». Un formulaire fermé par
  sa croix → « fermé ». L'îlot d'un document ouvert suit le badge sans recharger.
- **RB9. Thème sombre.** Réglages → Apparence → sombre : panneau, badges, en-tête d'îlot lisibles, aucun
  fond blanc autour de l'iframe hors du document lui-même.
- **RB10. Clavier.** Tab jusqu'à l'icône « Fichiers (2) », Entrée → le panneau s'ouvre ; Tab parcourt :
  ligne `rapport.html`, sa flèche, ligne `supertest.md`, sa flèche ; Entrée ou Espace sur une ligne ouvre
  l'îlot ; sur une flèche, télécharge ; Échap ferme.
- **RB11. Vue étroite → fenêtre.** Fenêtre du navigateur réduite à moins de 640 px de large (ou outils de
  développement en mode mobile), recharger : l'icône ouvre le panneau en **feuille en bas de l'écran** ;
  cliquer une ligne. Attendu : Timon ouvre un onglet (vue étroite) ; si Timon refuse (`openInIsland` →
  `false`, par ex. 32 onglets déjà ouverts), le panneau se ferme et une **fenêtre** s'ouvre au centre avec le
  nom du fichier, la flèche Télécharger et le document ; Échap ou la croix la ferme. Pour forcer le refus :
  ouvrir des îlots jusqu'à la limite (8 îlots / 12 onglets par îlot), puis cliquer une ligne.
- **RB12. Document disparu.** Dans l'îlot d'un document, remplacer l'id de l'URL n'est pas possible : à la
  place, ouvrir
  `http://127.0.0.1:3220/api/plugins/conversation-files/documents/00000000-0000-4000-8000-000000000000`
  → 404 `not_found` ; et un îlot gardé d'une mission supprimée affiche « Ce document n'est plus conservé. »
  (facultatif : supprimer une conversation qui a un îlot ouvert, recharger la page).
- **RB13. Langue.** Interface en anglais : « Files (2) », « Conversation files », « Download supertest.md »,
  « pending / answered / expired / closed », « This document is no longer kept. ».

### Phase C — ce que les tests automatiques prouvent déjà (pas à refaire à la main)
`GET /recent` (forme, tri, un seul appel à Timon, `mission_id` / `mission_title`, un compte ne voit jamais les
documents d'un autre, `expired` sans relire les missions inutiles, statut illisible → non expiré, 401, 400,
plafond 500, 503) ; regroupement par mission (mission au fichier le plus récent d'abord, fichiers du plus récent
au plus ancien) ; recherche par nom et titre sans casse ni accents, Échap ; lien vers `/chat?mission=<id>` ;
ouverture en îlot à droite et repli fenêtre avec l'iframe `allow-scripts allow-forms` ; téléchargement par le
même code que le popover ; états vide / chargement / indisponible ; un rechargement par rafale de changements ;
aucune largeur fixe au-delà de 240 px ; la skill du README est un `SKILL.md` dont les exemples donnent les noms
annoncés ; permissions inchangées (aucune sensible). Ce que les doublures ne savent pas dire : le rendu réel
dans le cockpit et la colonne du chat, le comportement de `navigate`, la vue superadmin.

### Phase C — à vérifier à la main
Prérequis communs ci-dessus (instance de dev lancée, conversation avec `supertest.md — plan de test` et
`rapport — synthèse`). En plus, une **seconde conversation** (autre mission, titre différent) où l'agent a
montré `donnees.csv — export` : demander à un agent, dans un nouveau chat, « Montre-moi avec ui_render un
document titré `donnees.csv — export` contenant un tableau et la source dans `<script type="text/csv"
id="source">` ».
- **RC1. Mettre à jour le plugin.** Après le merge, depuis `~/Workspace/timon-plugins/conversation-files` :
  `export PATH="$HOME/.asdf/shims:$PATH"` puis `sh scripts/dev-install.sh`.
  1. La feuille d'installation liste les **mêmes quatre permissions** (`ui-documents:read`, `missions:read`,
     `events:subscribe`, `realtime:publish`), **aucune sensible**, et **pas** `skills:write`. (Plugin déjà
     installé : Ctrl-C sur l'instance de dev, `dev-instance.sh start`, recharger la page.)
  2. `sh scripts/dev-install.sh check` → seulement `unsigned` (et `npm-missing` si npm manque), « 0 error(s) ».
     **Jamais lancé par une mission jusqu'ici** (§ 4.7) : c'est la première vraie exécution.
- **RC2. Ajouter le widget.** Cockpit (http://127.0.0.1:3220) → ajouter un widget → « Fichiers récents »
  (description « Les fichiers que vos agents ont montrés dans leurs conversations. »).
  1. La carte s'affiche sans cadre, titre « Fichiers récents » ; à droite de l'en-tête, une flèche circulaire
     (infobulle « Rafraîchir ») puis la poignée de Timon.
  2. Dessous : un champ « Chercher… », puis **deux groupes** : en premier la conversation au fichier le plus
     récent (celle de `donnees.csv` si elle a été faite en dernier), puis l'autre ; chaque groupe = son titre
     en petites capitales grises, puis ses fichiers (icône, nom, « il y a N min », badge s'il y a lieu,
     flèche Télécharger), du plus récent au plus ancien.
- **RC3. Navigation et ouverture.**
  1. Cliquer le titre d'un groupe → Timon ouvre cette conversation (URL `/chat?mission=…`) ; infobulle du
     titre : « Ouvrir la conversation « … » ».
  2. Revenir au cockpit, cliquer `supertest.md` → un îlot s'ouvre à droite, onglet « supertest.md », même
     en-tête et même aperçu qu'en RB4 ; recliquer → le même onglet est réactivé.
  3. Flèche de `donnees.csv` → un fichier **`donnees.csv`** contenant le CSV brut (pas de HTML) ; flèche de
     `rapport.html` → `rapport.html` sans le bootstrap de Timon (comme RB6).
- **RC4. 240 px.** Glisser le widget dans la colonne étroite à côté du chat (ou réduire son îlot au plus
  étroit) : rien ne déborde à l'horizontale, pas de barre de défilement horizontale ; les noms longs et les
  titres de mission longs finissent par « … » ; badge et flèche restent visibles. Avec beaucoup de fichiers,
  seule la liste défile (le champ de recherche reste en haut).
- **RC5. Recherche.** Taper `SUPER` → seul `supertest.md` reste (et son groupe) ; taper `synthese` (sans
  accent) → `rapport.html` reste (titre « rapport — synthèse ») ; taper `zzz` → « Aucun fichier ne
  correspond à « zzz ». » ; Échap → le champ se vide et tout revient. Aucune requête réseau pendant la
  frappe (onglet Réseau : pas de `recent` à chaque touche).
- **RC6. En direct.** Cockpit ouvert dans un onglet, chat dans un autre : demander à l'agent un nouveau
  document `nouveau.md — test direct` → en moins d'une seconde, sans recharger, sa conversation passe en tête
  du widget avec `nouveau.md` en premier. Répondre à un formulaire (RB8) → son badge passe à « répondu » dans
  le widget aussi. Le bouton Rafraîchir relance la liste (une requête `recent` dans l'onglet Réseau).
- **RC7. États.** Avec un compte sans aucun document (ou une instance neuve) : « Aucun fichier dans vos
  conversations récentes. », sans champ de recherche. Daemon de dev arrêté (Ctrl-C) puis Rafraîchir :
  « Indisponible » apparaît et la liste précédente reste ; relancer l'instance, Rafraîchir → le message part.
- **RC8. Vue étroite → fenêtre.** Comme RB11, mais depuis le widget : si Timon refuse l'îlot, une fenêtre
  s'ouvre au centre avec le document ; Échap ou la croix la ferme.
- **RC9. Thème sombre et clavier.** Thème sombre : widget lisible (titres de groupe, badges, champ). Tab
  depuis l'en-tête : Rafraîchir, la poignée, le champ, puis pour chaque groupe son titre, chaque ligne et sa
  flèche ; Entrée sur un titre → la conversation ; sur une ligne → l'îlot ; sur une flèche → le fichier.
- **RC10. Isolation, superadmin.** Avec un second compte sur l'instance de dev (s'il existe ; sinon passer) :
  ses fichiers n'apparaissent jamais dans votre widget, ni les vôtres dans le sien. Si votre compte est
  superadmin, le widget montre aussi les documents des missions des autres comptes : c'est la vue de Timon
  (D8), dite dans le README.
- **RC11. Skill de nommage.** Copier le bloc `SKILL.md` de la section « For your agents » du README dans un
  fichier `SKILL.md`, puis
  `TIMON_HOME=~/.timon-dev/mission-tags TIMON_API=http://127.0.0.1:3210 timon skill put conversation-files-naming --file SKILL.md`
  et `… timon skill attach conversation-files-naming --scope agent --target <un agent de dev>`. Dans un
  nouveau chat avec cet agent : « Montre-moi un plan de test en markdown avec ui_render » → le titre suit
  `nom.md — description` et la flèche télécharge un `.md` brut.
- **RC12. README et langue.** Le README rendu (GitHub ou un aperçu markdown) se lit d'un bout à l'autre ;
  interface en anglais : « Recent files », « Refresh », « Search… », « No files in your recent
  conversations. », « Open the conversation “…” ».

## Brief d'une tâche de phase

> Plugin Timon `conversation-files`. Lis `HANDOFF.md` en entier (§ 8 et la section de ta phase surtout) et
> exécute la phase N uniquement, en mode autonome.
