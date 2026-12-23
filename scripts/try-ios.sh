#!/usr/bin/env bash
# Tries the app in the iPhone simulator on a Mac: try-ios.sh path/to/HikingApp.app
set -euo pipefail
app=$1
id=com.hikingapp.personal
out=$(mktemp -d)

phone=$(xcrun simctl list devices available | grep -E 'iPhone [0-9]+ Pro \(' | tail -1 | grep -oE '[0-9A-F-]{36}')
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null
xcrun simctl list devices booted | tail -2
xcrun simctl install "$phone" "$app"
xcrun simctl privacy "$phone" grant location "$id"
xcrun simctl location "$phone" set 46.6500,8.0500

# Pictures as text, because the log is the only thing that every tool can read.
show() {
  xcrun simctl io "$phone" screenshot --type=png "$out/$1.png" > /dev/null 2>&1
  sips -s format jpeg -s formatOptions 45 --resampleHeight 900 "$out/$1.png" --out "$out/$1.jpg" > /dev/null
  echo "PICTURE $1"
  base64 -i "$out/$1.jpg" | fold -w 4000
  echo "END $1"
}

xcrun simctl launch "$phone" "$id"
sleep 25
show start
