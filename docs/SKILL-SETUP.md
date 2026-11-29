# Alexa skill setup

The skill needs a public endpoint first ([Docker](INSTALL-DOCKER.md) or [Proxmox](INSTALL-PROXMOX.md)).
Interaction models are generated for `de-DE`, `en-US`, `es-ES`, `fr-FR` and `it-IT`; spoken responses follow the request locale.

## 1. Generate the model

```bash
npm run skill:build
```

This writes `skill-package/` from `config/playlists.json`, the invocation name and `BASE_URL`. Re-run it
whenever playlists, synonyms or the invocation name change.

## 2. Create the skill

### Option A — Developer Console

1. Open <https://developer.amazon.com/alexa/console/ask> → **Create Skill**.
2. Name `AlexaTube`, default locale German (DE) (add the other locales under Language settings), type **Custom**, hosting **Provision your own**, template **Start from scratch**.
3. **Interfaces** → enable **Audio Player**.
4. **Build → JSON Editor**: paste `skill-package/interactionModels/custom/<locale>.json` (once per locale), save, **Build Model**.
5. **Endpoint**: HTTPS, `https://<your-domain>/alexa`, certificate type *My development endpoint has a certificate from a trusted certificate authority*.
   Behind Cloudflare (Tunnel or proxy) the certificate is a wildcard (`*.example.com`): choose *My development
   endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority* instead
   (`"sslCertificateType": "Wildcard"` in `skill.json`). With the wrong type Alexa rejects the certificate before
   sending anything, the test tab answers "Ich kann den angeforderten Skill nicht erreichen" and the server log stays empty.
6. **Test** tab: set the stage to **Development**.

### Option B — ASK CLI

```bash
npm i -g ask-cli && ask configure
ask deploy          # deploys skill-package/
```

## 3. Pin the skill ID

Copy the skill ID (`amzn1.ask.skill.…`) into `.env`:

```ini
SKILL_ID=amzn1.ask.skill.xxxxxxxx
```

Restart the service (`docker compose up -d` or `systemctl restart alexatube`). The server then rejects
requests from any other skill.

## 4. Use it

The skill is available on all devices linked to your developer account.

> "Alexa, open piraten sender" · "Alexa, ask piraten sender to play Sport"

Without naming the skill, "Alexa, play …" is routed to Amazon Music. To avoid the skill prefix, create an
Alexa routine with the custom action *"ask piraten sender to play Sport"*.

## Automatic model upload

Without this, every new playlist name needs a manual model import. With it, the web admin uploads the model
to Amazon on each save (only changed locales; Amazon rebuilds in a few minutes).

1. Install the ASK CLI and run `ask configure` once (creates an LWA security profile).
2. `ask util generate-lwa-tokens` → note the client ID, client secret and refresh token.
3. Set `SKILL_ID`, `ASK_CLIENT_ID`, `ASK_CLIENT_SECRET`, `ASK_REFRESH_TOKEN` in `.env` and restart.

## How voice requests are understood

- Alexa only matches speech against the interaction model. Free text (artists, titles) works only behind a
  fixed phrase: *"play …"*, *"search …"*, *"search the playlist …"*.
- *"play X"*: a known playlist (name, synonym, small typos) starts that playlist, anything else is searched on YouTube
  (the first hit is announced, "next" skips it).
- *"play the playlist X"*: known playlist, otherwise the best matching YouTube playlist.
- Inside an open conversation (after "open piraten sender"), the current playlists and your recent searches are
  injected as dynamic entities, so a bare answer like *"Sport"* works without a model rebuild.
- Admin → **To Echo** queues a playlist; it starts with the next *"Alexa, open piraten sender"*.

## Invocation name notes

- Set `invocationName` in `config/playlists.json` (or `INVOCATION_NAME`), then rebuild and re-import the model.
- Alexa requires lowercase letters and spaces only. Single-word names work for private development-stage
  skills but would be rejected in certification. If recognition is poor, use a two-word name such as `you play`.
