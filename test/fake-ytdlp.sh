#!/bin/sh
# yt-dlp test stub: returns a fixed playlist and generates a tone as MP3 via ffmpeg.
case "$*" in
  *results?search_query*)
    echo '{"entries":[{"id":"PLaaaaaaaaaaaa1","title":"Lofi Beats zum Lernen","channel":"Chillkanal","playlist_count":120,"thumbnails":[{"url":"https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg","width":480}]},{"id":"PLbbbbbbbbbbbb2","title":"Workout Hits 2025","channel":"Gym FM","playlist_count":35},{"id":"RDmixmixmixmix","title":"Mix (endlos)"},{"id":"PLcccccccccccc3","title":"Kurze Auswahl","channel":"Klein","playlist_count":6}]}'
    ;;
  *ytsearch*Folge*)
    echo '{"entries":[{"id":"eeeeeeeeee1","title":"Testserie - Folge 1: Anfang"},{"id":"eeeeeeeeee2","title":"Testserie - Folge 2: Mitte"},{"id":"eeeeeeeeee3","title":"Testserie - Folge 3: Ende"},{"id":"eeeeeeeeee4","title":"Testserie - Folge 4"},{"id":"eeeeeeeeee5","title":"Testserie - Folge 5"},{"id":"eeeeeeeeee6","title":"Testserie - Folge 6"},{"id":"eeeeeeeeee7","title":"Testserie Trailer"}]}'
    ;;
  *ytsearch*)
    echo '{"entries":[{"id":"sssssssssss","title":"Treffer Eins"},{"id":"ttttttttttt","title":"Treffer Zwei"}]}'
    ;;
  *--dump-single-json*)
    echo '{"entries":[{"id":"aaaaaaaaaaa","title":"Eins","duration":1500},{"id":"bbbbbbbbbbb","title":"Zwei","duration":2100},{"id":"ccccccccccc","title":"[Private video]"},{"id":"ddddddddddd","title":"Drei","duration":1000}]}'
    ;;
  *)
    # letztes Argument = URL, -o davor = Template
    for a in "$@"; do url="$a"; done
    id="${url##*v=}"
    while [ $# -gt 0 ]; do [ "$1" = "-o" ] && tpl="$2"; shift; done
    out=$(echo "$tpl" | sed "s/%(id)s/$id/; s/%(ext)s/mp3/")
    ffmpeg -loglevel error -f lavfi -i "sine=frequency=440:duration=3" -y "$out"
    ;;
esac
