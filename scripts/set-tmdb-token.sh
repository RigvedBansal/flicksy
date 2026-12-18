#!/bin/sh
# Stores a TMDB credential in ~/.config/flicksy/secrets.env without echoing it, then checks it with TMDB.
# Accepts either the long "API Read Access Token" or the short "API Key". Never enters the repository.
set -eu
FILE="$HOME/.config/flicksy/secrets.env"
mkdir -p "$(dirname "$FILE")"; touch "$FILE"; chmod 600 "$FILE"
printf "Paste your TMDB API Read Access Token or API Key (nothing will show), then press Enter: "
stty -echo; read -r TOKEN; stty echo; echo
TOKEN=$(printf '%s' "$TOKEN" | tr -d '[:space:]')
LEN=$(printf '%s' "$TOKEN" | wc -c | tr -d ' ')
[ "$LEN" -gt 0 ] || { echo "Nothing was received. Run this again."; exit 1; }
if [ "$LEN" -gt 60 ]; then KIND=TMDB_READ_TOKEN
  CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $TOKEN" https://api.themoviedb.org/3/authentication)
else KIND=TMDB_API_KEY
  CODE=$(curl -s -o /dev/null -w "%{http_code}" "https://api.themoviedb.org/3/authentication?api_key=$TOKEN")
fi
if [ "$CODE" != "200" ]; then
  echo "TMDB answered $CODE for a $LEN-character value, so nothing was saved."
  echo "The Read Access Token is about 200+ characters; the API Key is 32. Copy it again and rerun."
  exit 1
fi
grep -v '^TMDB_READ_TOKEN=\|^TMDB_API_KEY=' "$FILE" > "$FILE.tmp" || true
printf '%s=%s\n' "$KIND" "$TOKEN" >> "$FILE.tmp"
mv "$FILE.tmp" "$FILE"; chmod 600 "$FILE"
echo "Saved ($KIND, $LEN characters). TMDB accepted it. You can close this tab."
