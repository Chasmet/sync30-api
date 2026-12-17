# TikTok Content Posting API · relais sandbox de Cut

Mise en place optionnelle sur **le service Sync30 API existant**, dont les autres routes restent inchangées. Aucun nouveau serveur, aucune publication ni programmation automatique. Cette intégration utilise uniquement un sandbox TikTok de développement et le flux Web Login Kit du service HTTPS. Le client Android (PR Chasmet/CHK-Agent-Browser#125) appelle directement l'API Upload de brouillons avec le jeton éphémère délivré après consentement.

## Préconfigurer et activer uniquement après validation
- Enregistrer un véritable sandbox dans TikTok for Developers, ajouter les produits Login Kit Web et Content Posting API, scopes `user.info.basic,video.upload`, comptes de test autorisés et redirect URI exacte `https://sync30-api.onrender.com/tiktok-sandbox/callback`.
- Configurer les variables **sur Render**, sans les mettre dans GitHub/code/notes : `TIKTOK_SANDBOX_ENABLED=1`, `TIKTOK_SANDBOX_CLIENT_KEY`, `TIKTOK_SANDBOX_CLIENT_SECRET`, `TIKTOK_SANDBOX_REDIRECT_URI`. Ne jamais utiliser un client secret de production pour ce relais sandbox.
- Laisser le relais désactivé tant que ces prérequis ne sont pas satisfaits. Si configuration manquante ou invalide, les endpoints ne sont pas installés et les autres routes ne sont pas affectées. Aucun secret n'est renvoyé dans les pages, les logs ou les erreurs.
- Utiliser Node.js 18+ et un seul worker pour les essais (sessions mémoire, durée 10 minutes, 32 sessions). Vérifier que le proxy et les journaux ne conservent **pas** le querystring du callback OAuth, ni corps des requêtes/réponses. Configurer une limitation de débit en amont et éviter une exposition publique de production.
- Après activation et vérification, définir la variable **publique** GitHub Actions `CUT_TIKTOK_BROKER_URL=https://sync30-api.onrender.com/tiktok-sandbox` dans le dépôt CHK-Agent-Browser, puis compiler et signer la nouvelle APK avec la clé existante.

## Tests
`node --test test/tiktok-sandbox-broker.test.mjs`
Les tests utilisent un fournisseur OAuth fictif, vérifient les états, l'expiration, l'identité, les scopes, l'usage unique et l'absence de routes de publication. Aucun compte réel, téléchargement ou API TikTok réelle n'est testé avant enregistrement du sandbox et consentement utilisateur.
