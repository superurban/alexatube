#!/bin/sh
# yt-dlp test stub: returns a fixed playlist and streams a tone as WAV to stdout (ids starting with 'fail' fail).
case "$*" in
  *results?search_query*)
    echo '{"entries":[{"id":"PLaaaaaaaaaaaa1","title":"Lofi Beats zum Lernen","channel":"Chillkanal","playlist_count":120,"thumbnails":[{"url":"https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg","width":480}]},{"id":"PLbbbbbbbbbbbb2","title":"Workout Hits 2025","channel":"Gym FM","playlist_count":35},{"id":"RDmixmixmixmix","title":"Mix (endlos)"},{"id":"PLcccccccccccc3","title":"Kurze Auswahl","channel":"Klein","playlist_count":6}]}'
    ;;
  *ytsearch*Folge*)
    echo '{"entries":[{"id":"eeeeeeeeee1","title":"Testserie - Folge 1: Anfang"},{"id":"eeeeeeeeee2","title":"Testserie - Folge 2: Mitte"},{"id":"eeeeeeeeee3","title":"Testserie - Folge 3: Ende"},{"id":"eeeeeeeeee4","title":"Testserie - Folge 4"},{"id":"eeeeeeeeee5","title":"Testserie - Folge 5"},{"id":"eeeeeeeeee6","title":"Testserie - Folge 6"},{"id":"eeeeeeeeee7","title":"Testserie Trailer"}]}'
    ;;
  *ytsearch*langsam*)
    sleep 6
    echo '{"entries":[{"id":"sssssssssss","title":"Treffer Eins"},{"id":"ttttttttttt","title":"Treffer Zwei"}]}'
    ;;
  *ytsearch*kaputt*)
    echo '{"entries":[{"id":"failfailfai","title":"Gesperrt"},{"id":"sssssssssss","title":"Treffer Eins"}]}'
    ;;
  *ytsearch*)
    echo '{"entries":[{"id":"sssssssssss","title":"Treffer Eins"},{"id":"ttttttttttt","title":"Treffer Zwei"}]}'
    ;;
  *--dump-single-json*)
    echo '{"entries":[{"id":"aaaaaaaaaaa","title":"Eins","duration":1500},{"id":"bbbbbbbbbbb","title":"Zwei","duration":2100},{"id":"ccccccccccc","title":"[Private video]"},{"id":"ddddddddddd","title":"Drei","duration":1000}]}'
    ;;
  *)
    # letztes Argument = URL; "-o -" → Audio auf stdout (die App wandelt per ffmpeg in MP3)
    for a in "$@"; do url="$a"; done
    id="${url##*v=}"
    case "$id" in fail*) echo "ERROR: Video unavailable" >&2; exit 1 ;; esac
    ffmpeg -loglevel error -f lavfi -i "sine=frequency=440:duration=3" -f wav -
    ;;
esac
