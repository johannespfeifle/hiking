#!/usr/bin/env bash
# Tries the app in the iPhone simulator on a Mac: try-ios.sh path/to/HikingApp.app look|walk
# look: opens all screens and takes pictures, see look-ios.yaml.
# walk: records a walk, a rest and another walk while a different app is in front, and shows what was stored.
set -uo pipefail
app=$1
test=${2:-walk}
id=com.hikingapp.personal
out=$(mktemp -d)

phone=$(xcrun simctl list devices available | grep -E 'iPhone [0-9]+ Pro \(' | tail -1 | grep -oE '[0-9A-F]{8}-[0-9A-F-]{27}')
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null
xcrun simctl list devices booted | grep -B1 "$phone"
xcrun simctl install "$phone" "$app"
xcrun simctl privacy "$phone" grant location "$id"
xcrun simctl location "$phone" set 46.6500,8.0500

# Pictures as text, because the log can be read everywhere.
show() {
  [ -f "$out/$1.png" ] || xcrun simctl io "$phone" screenshot --type=png "$out/$1.png" > /dev/null 2>&1
  sips -s format jpeg -s formatOptions 45 --resampleHeight 900 "$out/$1.png" --out "$out/$1.jpg" > /dev/null
  echo "PICTURE $1"
  base64 -i "$out/$1.jpg" | fold -w 4000
  echo "END $1"
}
tap() {
  printf 'appId: %s\n---\n- scrollUntilVisible:\n    element: "%s.*"\n    timeout: 15000\n- tapOn: "%s.*"\n' "$id" "$1" "$1" > "$out/tap.yaml"
  maestro --device "$phone" test "$out/tap.yaml" > "$out/tap.txt" 2>&1 && echo "tapped $1" || { echo "NOT FOUND: $1"; tail -5 "$out/tap.txt"; }
}
db() { sqlite3 "$(xcrun simctl get_app_container "$phone" "$id" data)/Documents/SQLite/hiking.db" "$1"; }
points() { echo "$(date +%T) $1: $(db "SELECT count(*) || ' points, last ' || coalesce(time(max(t) / 1000, 'unixepoch', 'localtime'), '-') FROM trackPoints")"; }
since() { xcrun simctl spawn "$phone" log show --style compact --info --last "$1" --predicate "process == 'HikingApp'" > "$out/log.txt" 2>/dev/null; }
errors() {
  xcrun simctl spawn "$phone" log show --style compact --last "$1" --predicate "process == 'HikingApp' AND messageType >= error" 2>/dev/null | cut -c1-240 | sort -u -k6 | tail -15
}
walk() { xcrun simctl location "$phone" start --speed=2.5 --interval=1 "$@"; }

xcrun simctl launch "$phone" "$id"
sleep 20
show 1-map
if [ "$test" = look ]; then
  cp "$(dirname "$0")/look-ios.yaml" "$out/"
  (cd "$out" && maestro --device "$phone" test look-ios.yaml 2>&1 | tail -90)
  for picture in "$out"/look-*.png; do show "$(basename "$picture" .png)"; done
  errors 15m
  exit
fi
tap 'Layers'
tap 'Satellite'
tap 'Close'
sleep 8
show 2-satellite
tap 'Record'
sleep 8
show 3-recording
points 'started'

walk 46.6500,8.0500 46.6550,8.0500 # 556 m, almost 4 minutes
sleep 5
xcrun simctl launch "$phone" com.apple.Preferences > /dev/null
for i in 1 2 3 4; do sleep 60; points "walking, minute $i"; done
since 5m
echo "Batches handed over: $(grep -c 'Executing task' "$out/log.txt")"
for i in 2 4 6 7; do sleep $(( i == 7 ? 60 : 120 )); points "resting, minute $i"; done
since 12m
echo 'GPS requests:'
grep -iE 'accuracy|startUpdating|stopUpdating|ActivitySession' "$out/log.txt" | cut -c1-260 | sort -u -k4 | head -40
walk 46.6550,8.0500 46.6590,8.0500 # 445 m, 3 minutes
for i in 1 2 3; do sleep 60; points "walking again, minute $i"; done
xcrun simctl launch "$phone" "$id" > /dev/null
sleep 5
show 4-later
points 'app open again'
db "SELECT time(t / 1000, 'unixepoch', 'localtime'), round((lat - 46.65) * 111195), ele FROM trackPoints" | awk 'NR % 5 == 1' | head -60
errors 30m
