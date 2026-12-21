# Bot Discord /kabylie

Bot communautaire sur mesure pour le serveur privé **/kabylie** : identité blanche et minimaliste, JavaScript (Node.js 20+), discord.js v14, PostgreSQL, hébergé sur Render.

## Fonctionnalités

| Système | Ce qu'il fait |
|---|---|
| Statistiques | Panneau `/kabylie Statistiques` (membres, en ligne, en vocal, en stream, boosts, miniature) actualisé toutes les 48 h : un nouveau message est envoyé et l'ancien supprimé (un seul panneau visible), identifiant conservé en base |
| Invitations | `/invitations [membre]` : invitations depuis toujours et invités encore présents sur le serveur |
| Rôles boosters | Panneau « Créer mon rôle », formulaire nom + couleur HEX, un seul rôle par booster, placé juste au-dessus du rôle de référence |
| Giveaways | `/giveaway create / end / reroll / cancel / list`, participation par bouton, reprise après redémarrage |
| Tickets | Panneaux, catégories, rôles staff, messages, boutons : tout est configurable par commandes ; fermeture, réouverture, suppression, ajout/retrait de membres, claim, transcription HTML ou TXT |
| Modération | `/timeout`, `/untimeout`, `/kick`, `/bl` (blacklist + bannissement du serveur), `/unbl` (retire + débannit), `/listebl`, `/lock`, `/unlock` |
| Vocaux temporaires | Salon « Voc de … » avec panneau de gestion (nom, limite, verrou, bannir, autoriser…) |
| Anti-liens | Suppression + exclusion de 1 minute, listes blanches de domaines, salons et rôles |
| Fun | `/8ball /coinflip /dice /meme /avatar /userinfo /serverinfo /poll /ship /choose` |
| Logs | Journal en base + salons de logs configurables par catégorie |

Charte graphique : toutes les embeds sont blanches (#FFFFFF) avec le footer `/kabylie`, boutons gris par défaut (rouge uniquement pour supprimer), très peu d'emojis. Elle est imposée par `src/utils/embeds.js` et `src/utils/buttons.js`.

## 1. Developer Portal

1. Allez sur <https://discord.com/developers/applications> → **New Application**.
2. Onglet **General Information** : copiez l'**Application ID** (c'est `CLIENT_ID`).
3. Onglet **Bot** :
   - **Reset Token** → copiez le jeton (c'est `DISCORD_TOKEN`). Ne le partagez jamais.
   - Activez **Server Members Intent** et **Message Content Intent** (indispensables : statistiques, boosters, anti-liens).
   - Laissez **Presence Intent** désactivé (inutile).
   - Désactivez **Public Bot** si le bot ne doit pas être invitable par d'autres.
4. Invitez le bot avec ce lien (remplacez `CLIENT_ID`) :

```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot%20applications.commands&permissions=1099798015094
```

Permissions demandées (uniquement celles utilisées) : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, lire l'historique, ajouter des réactions, gérer les messages, gérer les salons, gérer les rôles, gérer le serveur (lecture des invitations), expulser des membres, bannir des membres, exclure temporairement des membres, déplacer des membres, se connecter.

Intents utilisés par le code : `Guilds`, `GuildMembers`, `GuildMessages`, `MessageContent`, `GuildVoiceStates`, `GuildModeration`, `GuildInvites`.

### Hiérarchie des rôles (important)

Dans **Paramètres du serveur → Rôles**, glissez le rôle du bot **au-dessus** de :
- le rôle `1583589329375207517` (les rôles de boosters sont créés juste au-dessus ; le bot doit être **au moins 2 positions plus haut**) ;
- tous les rôles que le bot doit pouvoir modérer (il ne peut pas sanctionner un membre dont le rôle est supérieur ou égal au sien).

## 2. Installation locale

```bash
npm install
cp .env.example .env     # puis remplissez le fichier
npm run deploy:commands  # enregistre les commandes slash sur le serveur
npm start
```

`npm run deploy:commands` n'a besoin que de `DISCORD_TOKEN`, `CLIENT_ID` et `GUILD_ID`. Relancez-le à chaque modification de la définition d'une commande. Les migrations de base de données s'appliquent automatiquement au démarrage.

Variables (voir `.env.example`) : `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `DATABASE_URL`, `PORT`, `CRON_SECRET` (facultatif), `DATABASE_SSL` (auto), `LOG_LEVEL`. Le bot refuse de démarrer, avec un message clair, si une variable est manquante ou invalide.

## 3. Configuration initiale sur Discord

Toutes les commandes de configuration sont réservées aux administrateurs.

1. `/logs definir salon:#logs` : salon des logs (option `categorie` pour un salon par catégorie).
2. `/ticket panel creer salon:#tickets titre:… description:…`, puis `/ticket categorie ajouter panel:… nom:… bouton:…` (option `categorie_discord` pour choisir la catégorie Discord des tickets), puis `/ticket staff ajouter categorie:… role:@Staff`.
   - Messages d'accueil et de fermeture : `/ticket categorie message` (variables `{user}`, `{category}`, `{staff}`). Texte du panneau sur plusieurs lignes : `/ticket panel texte`.
   - Transcriptions : `/ticket config transcripts salon:#archives format:html`.
3. `/antilinks domaine ajouter domaine:youtube.com`, `/antilinks salon ajouter`, `/antilinks role ajouter`, `/antilinks etat`.
4. `/voice staff ajouter role:@Staff` : rôles autorisés à gérer tous les vocaux temporaires.
5. `/boosterrole politique action:supprimer|conserver` : sort du rôle quand le membre cesse de booster (défaut : supprimer).
6. `/stats actualiser` : force l'actualisation du panneau de statistiques.

Les panneaux de statistiques et de boosters sont publiés **automatiquement** au démarrage (identifiants des salons dans `src/config/constants.js`).

## 4. GitHub

```bash
git init
git add .
git commit -m "Bot /kabylie"
git branch -M main
git remote add origin https://github.com/VOTRE-COMPTE/kabylie-bot.git
git push -u origin main
```

Le fichier `.gitignore` exclut `.env` et `node_modules` : le jeton ne part jamais sur GitHub. Dépôt privé recommandé.

## 5. Déploiement sur Render

### a) Base PostgreSQL
1. Render → **New → PostgreSQL**. Nom : `kabylie-db`, région : la même que le Web Service.
2. Une fois créée, copiez l'**Internal Database URL** (le Web Service est dans la même région).

### b) Web Service (le bot)
**Option rapide** : **New → Blueprint**, choisissez le dépôt : Render lit `render.yaml` et crée le Web Service et le Cron Job. Renseignez ensuite les variables marquées « à saisir ».

**Option manuelle** : **New → Web Service**, connectez le dépôt GitHub, puis :
- Runtime : Node · Build command : `npm ci && npm run check` (le build échoue en listant les fichiers manquants si l'envoi sur GitHub est incomplet) · Start command : `npm start`
- Health check path : `/health`
- Variables : `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `DATABASE_URL` (l'Internal URL), `NODE_VERSION=20`, `CRON_SECRET` (au moins 16 caractères aléatoires).

Choisissez une instance qui **ne se met pas en veille** : un bot Discord doit rester connecté en permanence (vérifiez les offres actuelles sur le site de Render).

### c) Cron Job (filet de sécurité)
**New → Cron Job**, même dépôt. Schedule : `*/15 * * * *`. Build : `echo ok`. Commande :

```
curl -fsS --max-time 60 -X POST -H "x-cron-secret:$CRON_SECRET" "$BOT_URL/internal/tick"
```

Variables : `CRON_SECRET` (même valeur que le bot) et `BOT_URL` (l'adresse publique du Web Service, ex. `https://kabylie-bot.onrender.com`).

Le Cron Job ne fait **pas** tourner le bot : il demande au bot d'exécuter les tâches dont l'échéance est passée (par exemple si un redémarrage a fait manquer une échéance). Même sans lui, le bot exécute ses tâches seul.

### d) Mises à jour
Chaque `git push` sur `main` redéploie le bot. Les composants (boutons, menus, formulaires) ne dépendent d'aucun état en mémoire : ils continuent de fonctionner après redéploiement.

## 6. Fiabilité

- **Persistance** : tout est en PostgreSQL (jamais sur le disque du service). Migrations numérotées dans `src/database/migrations`, appliquées sous verrou.
- **Pas de doublon** : verrous consultatifs PostgreSQL pour les tâches et la publication des panneaux, verrous en mémoire par membre, contraintes uniques en base (un ticket ouvert par catégorie, une participation par giveaway, un rôle par booster), transitions d'état atomiques (un giveaway ne peut être terminé qu'une fois).
- **Statistiques** : « En ligne » est le décompte approximatif fourni par Discord. L'échéance de 48 h est enregistrée en base ; un redéploiement ne la décale pas et n'envoie pas de second panneau. À chaque actualisation, un nouveau message est envoyé puis l'ancien est supprimé ; si la base perd l'identifiant, les anciens panneaux du bot encore visibles sont retrouvés et nettoyés.
- **Permissions** : vérifiées côté serveur à chaque exécution (pas seulement l'affichage) ; le rôle `1583589534476804257` n'accède qu'à `/timeout` et `/untimeout` ; le rôle modérateur `1583854811873280080` accède à la modération courante (`/timeout /untimeout /listebl /lock /unlock`) ; `/kick`, `/bl`, `/unbl` (bannissement et débannissement) et toute la configuration restent réservés aux administrateurs.
- **Erreurs** : gestionnaire central, toute interaction reçoit une réponse, les erreurs inattendues portent une référence retrouvable dans les logs.
- **Arrêt propre** sur SIGTERM (déploiements Render).

## 7. Comportements à connaître

- **Invitations** : le bot compare le compteur d'utilisation des invitations à chaque arrivée pour savoir laquelle a servi. Le total « depuis toujours » additionne les utilisations de toutes les invitations du membre (celles qui existaient déjà à l'installation incluses, et même celles supprimées depuis, tant que le bot les a vues). « Encore sur le serveur » ne compte que les arrivées suivies individuellement depuis l'activation : un membre arrivé avant ne peut pas être rattaché à une invitation. Les arrivées via l'URL personnalisée du serveur ou pendant une coupure du bot ne sont pas attribuables à un membre. Nécessite la permission « Gérer le serveur » ; sans elle, `/invitations` l'indique clairement.

- **Anti-liens** : les administrateurs et le propriétaire sont ignorés (ils ne peuvent pas être exclus). Les extensions courtes (`.fr`, `.me`, `.co`…) ne sont détectées que précédées de `http://`, `www.` ou suivies d'un chemin, pour éviter de sanctionner une faute de frappe comme « salut.me ». Les extensions courantes (`.com`, `.gg`, `.io`, `.xyz`…) sont détectées même sans protocole. Un message modifié est contrôlé à nouveau.
- **/lock** : seules les permissions d'envoi (messages, fils) sont modifiées, avec sauvegarde et restauration exactes ; le rôle `1583589534476804257` et le bot gardent l'accès en écriture.
- **Vocaux temporaires** : un seul salon par propriétaire ; le panneau est dans le chat du salon vocal ; le salon est supprimé quand il est vide. Discord limite les renommages (2 par 10 minutes).
- **Blacklist** : `/bl` bannit le membre du serveur (par mention ou par identifiant, même s'il est parti) et l'ajoute à la blacklist ; `/unbl` fait l'inverse. Le bot doit avoir la permission « Bannir des membres ». La blacklist interne empêche aussi l'usage des tickets, giveaways, rôles boosters, vocaux temporaires et commandes fun.
- **/meme** utilise le service public meme-api.com (contenus NSFW et spoilers écartés) ; s'il est indisponible, la commande l'indique.

## 8. Tests

Les tests utilisent de faux objets Discord et une **vraie base PostgreSQL de test** (ils vident des tables : le nom de la base doit contenir « test »).

```bash
createdb kabylie_test
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/kabylie_test npm test
```

Ils couvrent notamment : concurrence (clics et événements simultanés), permissions et hiérarchie, restauration des salons verrouillés, panneaux sans doublon, giveaways, tickets, anti-liens, validité des composants et des commandes selon les limites de Discord. **Ils ne remplacent pas un essai réel sur votre serveur** : la connexion à Discord elle-même n'est pas simulée.

## 9. Structure

```
src/
  index.js  server.js
  config/        env.js (validation), constants.js (identifiants, couleur)
  commands/      moderation/ giveaways/ tickets/ fun/ administration/
  events/        ready, interactionCreate, messageCreate, messageUpdate, voiceStateUpdate,
                 guildMemberUpdate, guildMemberRemove, channelDelete
  systems/       logs statistics boosterRoles giveaways tickets moderation temporaryVoice antiLinks
  components/    router.js (boutons, menus, formulaires)
  database/      connection.js migrate.js migrations/ repositories/
  scheduler/     tâches planifiées sous verrou PostgreSQL
  handlers/      loader.js
  utils/         embeds, buttons, permissions, erreurs, verrous, durées…
scripts/deployCommands.js     tests/     render.yaml
```

## 10. Dépannage

| Symptôme | Cause probable |
|---|---|
| « Configuration invalide » au démarrage | Variable manquante : voir `.env.example` |
| Les commandes n'apparaissent pas | `npm run deploy:commands` non exécuté, ou bot invité sans `applications.commands` |
| « Il me manque des permissions » | Permissions du bot ou position de son rôle (voir §1) |
| Rôle booster non créé : « hiérarchie » | Le rôle du bot doit être au moins 2 positions au-dessus du rôle de référence |
| `Cannot find module …` au démarrage | Fichier absent de GitHub (envoi incomplet) : lancez `npm run check` pour les lister, puis `git add -A`, `git commit`, `git push`. Sur le site GitHub, un envoi est limité à 100 fichiers à la fois |
| Anti-liens inactif | **Message Content Intent** désactivé, ou permission « Gérer les messages » manquante |
| Panneau de statistiques absent | Permissions du bot dans le salon `1583849467839385721` (voir les logs de démarrage) |
