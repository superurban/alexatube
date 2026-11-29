# Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Server exits: `BASE_URL must be a public https:// URL` | Set `BASE_URL` to the public HTTPS URL |
| Server exits: `AUDIO_SECRET is missing or too short` | Set `AUDIO_SECRET` (≥ 16 chars) |
| Alexa: "There was a problem with the requested skill's response" | Endpoint unreachable or certificate invalid: `curl https://<domain>/healthz`; check logs |
| `403` on `/alexa` | Wrong `SKILL_ID`, or request not from Alexa |
| `403` on `/audio/…` | Signature mismatch — `AUDIO_SECRET` changed after the URL was issued; start playback again |
| `502` on `/audio/…`, extraction errors | Outdated yt-dlp (rebuild with `--no-cache` or `yt-dlp -U`), or bot check → set `YTDLP_COOKIES` |
| Playlist not recognised | Name not in the interaction model: `npm run skill:build`, re-import, **Build Model** |
| Alexa starts Amazon Music | Skill not addressed: say "ask piraten sender to …" or use a routine |
| First track takes several seconds | Not yet cached; later tracks are pre-fetched |
| Disk full | Lower `CACHE_MAX_MB` |

## Logs

```bash
docker compose logs -f                    # Docker
journalctl -u alexatube -f                # LXC / systemd
```

## Test the audio path

```bash
yt-dlp --js-runtimes node -F "<playlist-or-video-url>"
```

If this fails on the host or in the container, the issue is yt-dlp/YouTube, not the skill.
