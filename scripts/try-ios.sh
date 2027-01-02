#!/usr/bin/env bash
# Tries the app in the iPhone simulator on a Mac: try-ios.sh path/to/HikingApp.app look|walk|power|pins|seal
# look: opens all screens and takes pictures, one of each.
# walk: records a walk, a rest and another walk while a different app is in front, and shows what was stored.
# power: how much the app calculates while it records, on the screen and behind another app. That is all a Mac can tell about the battery.
# pins: taps saved places on the map, first with 3 of them, then with 200.
# seal: gives the app the unencrypted data of an older version, and looks whether all of it is there and nothing can be read any more.
# The app has to be built with EXPO_PUBLIC_TEST_KEY, the key of its database, and this script needs the same one.
set -uo pipefail
app=$1
test=${2:-walk}
id=com.hikingapp.personal
out=$(mktemp -d)
# The tool that taps needs minutes to start on a slow Mac.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000

phone=$(xcrun simctl list devices available | grep -E 'iPhone [0-9]+ Pro \(' | tail -1 | grep -oE '[0-9A-F]{8}-[0-9A-F-]{27}')
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null
xcrun simctl list devices booted | grep -B1 "$phone"
xcrun simctl location "$phone" set 46.6500,8.0500

# Pictures as text, because the log can be read everywhere.
show() {
  [ -f "$out/$1.png" ] || xcrun simctl io "$phone" screenshot --type=png "$out/$1.png" > /dev/null 2>&1
  sips -s format jpeg -s formatOptions 45 --resampleHeight 900 "$out/$1.png" --out "$out/$1.jpg" > /dev/null
  echo "PICTURE $1"
  base64 -i "$out/$1.jpg" | fold -w 4000
  echo "END $1"
}
# What the tool that taps shall do, collected here and then done in one go by `tapAll`.
flow=$out/flow.yaml
step() { echo "- $1" >> "$flow"; }
start() { printf 'appId: %s\n---\n' "$id" > "$flow"; }
# tap what expected: tries again while what it should open is not there.
tap() {
  step "extendedWaitUntil: { visible: '$1', timeout: 12000, optional: true }"
  if [ $# -gt 1 ]; then
    step "repeat: { times: 3, while: { notVisible: '$2' }, commands: [{ tapOn: { text: '$1', optional: true } }, { waitForAnimationToEnd: { timeout: 3000 } }] }"
  else
    step "tapOn: { text: '$1', optional: true }"
  fi
}
# swipe UP|DOWN [text]: starts at this text, or in the middle of the window.
swipe() {
  local where="start: '50%,78%', end: '50%,48%'"
  [ "$1" = DOWN ] && where="start: '50%,50%', end: '50%,84%'"
  [ $# -gt 1 ] && where="from: { text: '$2' }, direction: $1"
  step "swipe: { $where, duration: 250, optional: true }"
}
picture() { step "waitForAnimationToEnd: { timeout: ${2:-1500} }"; step "takeScreenshot: '$1'"; }
# Installs the app without any data and opens it.
fresh() {
  xcrun simctl uninstall "$phone" "$id" 2>/dev/null
  xcrun simctl install "$phone" "$app"
  xcrun simctl privacy "$phone" grant location "$id"
  xcrun simctl launch "$phone" "$id"
  sleep 20
}
# What the app and the tool were doing when a try ended early. An app that rests needs almost no CPU, so it did not hang.
whatHappened() {
  local app_pid cpu
  app_pid=$(pgrep -f 'HikingApp.app/HikingApp' | head -1)
  if [ -n "$app_pid" ]; then
    cpu=$(ps -o %cpu= -p "$app_pid" | tr -d ' ')
    echo "The app uses $cpu % CPU."
    cpu=${cpu%%[.,]*}
    [ "${cpu:-0}" -ge 30 ] && sample "$app_pid" 3 2>/dev/null | sed -n '/Call graph/,/Binary Images/p' | cut -c1-200 | head -120
  else
    echo 'The app is no longer running.'
  fi
  echo 'The tool said:'
  find ~/.maestro/tests -name maestro.log -exec cat {} + 2>/dev/null | grep -E 'ERROR|Exception|[Tt]imed? ?out' | tail -12 | cut -c1-300
  show "stuck-$1"
}
# Does all steps and writes each as it happens. Returns 1 if the tool did not get to the end.
tapOnce() {
  local log=$out/steps.txt waited=0 pid follow ended=0
  : > "$log"
  (cd "$out" && exec maestro --device "$phone" test "$flow") > "$log" 2>&1 &
  pid=$!
  tail -f "$log" | while IFS= read -r line; do [ -n "${line// /}" ] && echo "$(date +%T) $line"; done &
  follow=$!
  while kill -0 "$pid" 2>/dev/null && [ "$waited" -lt "${LIMIT:-1200}" ]; do
    sleep 5
    waited=$((waited + 5))
    # The tool sometimes breaks down and never ends.
    grep -q 'Exception in thread "main"' "$log" && break
  done
  if kill -0 "$pid" 2>/dev/null; then
    ended=1
    whatHappened "$1"
    pkill -P "$pid"; kill "$pid" 2>/dev/null; pkill -f maestro.cli
  elif ! wait "$pid"; then
    ended=1
    whatHappened "$1"
  fi
  sleep 1
  kill "$follow" 2>/dev/null; pkill -f "tail -f $log"
  return "$ended"
}
# A real phone keeps measuring while it lies still. The simulator does not, so it goes to and fro by a metre, for half an hour.
# Positions from `set` have no speed, as if they came from Wi-Fi, and a recording leaves those out.
lie() { xcrun simctl location "$phone" start --speed=0.1 --interval=4 $(for _ in $(seq 90); do echo 46.65001,8.0500 46.65000,8.0500; done); }
# The tool often breaks down on a busy Mac, so it gets a second try with a fresh app.
tapAll() {
  [ "$test" = look ] && lie
  if ! tapOnce 1; then
    echo '##[warning]The tool that taps did not get to the end. Trying again.'
    find ~/.maestro/tests "$out" -name 'look-*.png' -delete 2>/dev/null
    alive
    fresh
    [ "$test" = look ] && lie
    if ! tapOnce 2; then
      echo '##[error]The tool that taps did not get to the end twice, so not everything was tried.'
      failed=1
    fi
  fi
  find ~/.maestro/tests -name 'look-*.png' -exec cp {} "$out/" \; # Where newer versions put them.
  for file in "$out"/look-*.png; do [ -f "$file" ] && show "$(basename "$file" .png)"; done
}
data() { xcrun simctl get_app_container "$phone" "$id" data; }
# The first line only says that there is a key.
db() {
  local file; file=$(data)/Documents/SQLite/hiking.db
  if [ "$(head -c 15 "$file")" = 'SQLite format 3' ]; then sqlite3 "$file" "$1"; return; fi # An app from before the encryption.
  sqlcipher "$file" "PRAGMA key = \"x'$EXPO_PUBLIC_TEST_KEY'\"; $1" | sed '1{/^ok$/d;}'
}
batteryLog() {
  echo 'Battery log:'; db 'SELECT data FROM powerLog ORDER BY id' | head -80
  [ "$(db 'SELECT count(*) FROM powerLog')" -gt 1 ] || { echo '##[error]The battery log is empty.'; failed=1; }
}
points() { echo "$(date +%T) $1: $(db "SELECT count(*) || ' points, last ' || coalesce(time(max(t) / 1000, 'unixepoch', 'localtime'), '-') FROM trackPoints")"; }
since() { xcrun simctl spawn "$phone" log show --style compact --info --last "$1" --predicate "process == 'HikingApp'" > "$out/log.txt" 2>/dev/null; }
errors() {
  xcrun simctl spawn "$phone" log show --style compact --last "$1" --predicate "process == 'HikingApp' AND messageType >= error" 2>/dev/null | cut -c1-240 | sort -u -k6 | tail -15
}
running() { pgrep -f 'HikingApp.app/HikingApp' > /dev/null; }
# Fails the test if the app is no longer there, with what it said last.
alive() {
  if running; then return "${failed:-0}"; fi
  echo '##[error]The app closed by itself.'
  xcrun simctl spawn "$phone" log show --style compact --last 20m --predicate "process == 'HikingApp' AND eventMessage CONTAINS 'Unhandled JS'" 2>/dev/null | tail -5
  exit 1
}
walk() { xcrun simctl location "$phone" start --speed=2.5 --interval=1 "$@"; }

fresh
show 1-map
start
if [ "$test" = seal ]; then
  folder=$(data)/Documents
  first() { [ -f "$1" ] && head -c 15 "$1" | LC_ALL=C tr -c 'a-zA-Z0-9 ' . || echo none; }
  state() { echo "$1:"; ls -l "$folder/SQLite" "$folder/photos" 2>/dev/null; echo "The database begins with: $(first "$folder/SQLite/hiking.db")"; }
  # readable words...: fails for each that can be read in a file of the app.
  readable() {
    for word in "$@"; do
      found=$(grep -rlaF "$word" "$(data)" 2>/dev/null)
      [ -z "$found" ] || { echo "##[error]$word can be read in $found"; failed=1; }
    done
  }
  is() { [ "$2" = "$3" ] && echo "$1: $2" || { echo "##[error]$1: $2 instead of $3"; failed=1; }; }
  state 'A new app'
  is 'Lists in a new app' "$(db 'SELECT count(*) FROM lists')" 3
  xcrun simctl terminate "$phone" "$id"; sleep 2
  # The same as an older version left it: no encryption, and the newest changes beside the file.
  db "ATTACH DATABASE '$out/old.db' AS old KEY ''; SELECT sqlcipher_export('old'); PRAGMA old.user_version = $(db 'PRAGMA user_version');"
  rm "$folder"/SQLite/hiking.db*
  mkdir -p "$folder/photos"
  photo=$(find assets/maps -name '*.jpg' | head -1)
  cp "$photo" "$folder/photos/photo1.jpg"
  echo 'left over' > "$(data)/Library/Caches/hiking-backup-old.txt"
  sqlite3 "$out/old.db" "PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;
    INSERT INTO places (id, listId, name, note, lat, lng, createdAt) VALUES ('p1', 'been-there', 'Testhut Alpha', 'Word of the note', 46.65, 8.05, 1);
    INSERT INTO photos (id, placeId, file) VALUES ('photo1', 'p1', 'photo1.jpg');
    INSERT INTO hikes (id, name, note, status, startedAt, endedAt, activeMs, segment, segmentStartedAt, distance, ascent, descent, movingMs) VALUES ('h1', 'Testhike Beta', '', 'finished', 1, 2, 3, 0, 1, 1.5, 0.1, 0, 0);
    WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 49999) INSERT INTO trackPoints (hikeId, segment, lat, lng, ele, t) SELECT 'h1', 0, 46.6 + i / 7e5, 8 + i / 3e5, 1000 + i % 300, i FROM n;" ".shell cp '$out/old.db' '$folder/SQLite/hiking.db'; cp '$out/old.db-wal' '$folder/SQLite/hiking.db-wal'"
  state 'Before'
  is 'It begins with' "$(first "$folder/SQLite/hiking.db")" 'SQLite format 3'
  xcrun simctl launch "$phone" "$id"
  sleep 15
  state 'After'
  [ "$(first "$folder/SQLite/hiking.db")" != 'SQLite format 3' ] || { echo '##[error]The database is not encrypted.'; failed=1; }
  is 'Places' "$(db 'SELECT name, note FROM places')" 'Testhut Alpha|Word of the note'
  is 'Points of the hike' "$(db 'SELECT count(*), max(t) FROM trackPoints')" '50000|49999'
  is 'Photos' "$(ls "$folder/photos" | xargs)" 'photo1.jpg.sealed'
  is 'Databases' "$(cd "$folder/SQLite" && ls *.db | xargs)" 'hiking.db'
  is 'Left over' "$(ls "$(data)/Library/Caches" | grep -c txt)" 0
  readable 'Testhut Alpha' 'Word of the note' 'Testhike Beta'
  tap Places 'Been there.*'
  tap 'Been there, [0-9]+' 'Edit list Been there'
  picture look-seal-1-list
  tap 'Testhut Alpha.*' Directions
  picture look-seal-2-photo 3000
  tap Settings 'Hiking map'
  step "scrollUntilVisible: { element: 'It is encrypted.*', timeout: 20000, optional: true }"
  step "assertVisible: { text: 'It is encrypted on this phone.*' }"
  picture look-seal-3-settings
  tapAll
  # Once more, now that it is encrypted.
  xcrun simctl terminate "$phone" "$id"; sleep 2
  xcrun simctl launch "$phone" "$id"; sleep 12
  is 'Points after another start' "$(db 'SELECT count(*) FROM trackPoints')" 50000
  readable 'Testhut Alpha' 'Word of the note' 'Testhike Beta'
  echo 'What the app said:'; since 10m; grep -iE 'encrypt|could not|error' "$out/log.txt" | cut -c1-260 | tail -20
  alive
  exit $?
fi
if [ "$test" = look ]; then
  scroll() { step "scrollUntilVisible: { element: '$1', timeout: 15000, optional: true }"; }
  tap Settings 'Satellite.*'
  picture look-01-settings
  tap 'Satellite.*'
  tap Close
  picture look-02-satellite 8000
  tap Settings 'Hiking map'
  tap 'Hiking map'
  picture look-02-back 2000
  # Its lines and symbols go below the names of the map. The street map has no place for that, so there they are on top.
  scroll 'Public transport'
  tap 'Public transport'
  picture look-02-settings-scrolled
  tap Close
  picture look-02-transport 8000
  tap Settings 'Street map'
  tap 'Street map'
  tap Close
  picture look-02-street 8000
  tap Settings 'Hiking map'
  tap 'Hiking map'
  tap Close
  picture look-02-transport-again 6000
  tap Settings 'Hiking map'
  scroll 'Public transport'
  tap 'Public transport'
  tap Close
  tap 'My position'
  picture look-03-located 6000
  tap 'My position'
  picture look-04-compass
  tap Record Hike
  picture look-04-sports 2000
  tap Record # Closes them.
  # Moving the map ends the compass. Without it, the location has to come back to the middle after "Start walking".
  step "swipe: { start: '50%,40%', end: '30%,30%', duration: 600 }"
  tap 'My position'
  tap Plan 'Plan a route'
  step "tapOn: { point: '30%,25%' }"
  step "tapOn: { point: '60%,35%' }"
  picture look-05-plan 6000
  tap Hikes Recorded
  picture look-05-plan-waits 2000 # Behind the other window, with a dot at "plan".
  tap Plan 'Plan a route'
  tap Plan Layers # Makes the open plan small.
  tap Layers 'Hiking map'
  scroll 'Swiss trails'
  tap 'Swiss trails'
  picture look-06-plan-layers 5000
  tap Back 'Plan a route'
  tap Save 'Start walking'
  picture look-07-route
  swipe DOWN 'Distance' # Starts inside the window, not at its title.
  picture look-07-small 5000
  swipe UP '[0-9]{8}_.*'
  tap 'Start walking'
  tap Allow
  picture look-08-walking 6000
  tap 'Show the recording' Finish # The banner. The circle does the same.
  picture look-09-numbers
  swipe DOWN
  picture look-11-map-again 5000
  tap Recording Finish
  tap Finish Cancel
  picture look-12-finish
  step "tapOn: { point: '69%,54%' }" # "Finish" in the question. The window behind it has the same button.
  picture look-13-finished 3000
  scroll 'Share battery log'
  tap 'Share battery log'
  picture look-13-share 4000
  # A tap beside the list of apps closes it. The second one only hits the map, if the first was enough.
  for i in 1 2; do step "tapOn: { point: '40%,14%' }"; step 'waitForAnimationToEnd: { timeout: 2000 }'; done
  picture look-13-shared
  tap Hikes Recorded # The second tap can have chosen a line on the map.
  tap Recorded
  step "tapOn: { text: '[0-9]{8}_.*', index: 0, optional: true }"
  tap Edit 'Delete hike'
  picture look-13-edit
  for i in 0 1; do step "tapOn: { text: 'Name', index: $i, optional: true }"; done # The word above the field, and the field.
  picture look-13-keyboard 5000
  tap Close
  tap Places 'Been there.*'
  picture look-14-places
  tap 'Been there, [0-9]+' 'Edit list Been there' # The last of the three comes to the top.
  picture look-14-places-open 2000
  swipe UP
  picture look-14-places-tall
  tap 'New list' Icon
  picture look-15-new-list
  tap Close
  tap Hikes Recorded
  picture look-16-hikes
  swipe UP
  picture look-16-hikes-tall 2000
  swipe DOWN
  picture look-16-hikes-low 2000
  tap Planned # Only a route has a map to save.
  step "longPressOn: { text: '[0-9]{8}_.*', index: 0, optional: true }"
  picture look-16-held 2000
  step "tapOn: { text: '[0-9]{8}_.*', index: 0, optional: true }" # Puts the buttons away.
  step "tapOn: { text: '[0-9]{8}_.*', index: 0, optional: true }" # Opens the page and moves the map.
  picture look-16-opened 5000
  swipe UP
  picture look-16-tall 2000
  tap 'Save the map'
  picture look-16-saving 9000
  swipe UP
  picture look-16-scrolled 2000
  swipe DOWN # A page without anything typed fits, so there is nothing to scroll back.
  picture look-16-pulled 2000
  swipe UP
  step "swipe: { start: '45%,15%', end: '45%,30%', duration: 250 }" # At the title.
  picture look-16-lower 2000
  step "swipe: { from: { text: 'Taller window' }, direction: DOWN, duration: 300, optional: true }"
  picture look-16-small 4000
  tap Close
  tap Settings 'Planned hikes'
  swipe UP
  picture look-19-settings-tall 2000
  swipe UP
  picture look-19-settings-scrolled 2000
  swipe DOWN
  swipe DOWN
  picture look-19-settings-low 2000
  tap 'Recorded hikes'
  tap Close
  picture look-16-lines 5000
  tap Search 'Search the map'
  step 'waitForAnimationToEnd: { timeout: 6000 }' # The first letters are lost while the keyboard still opens.
  step 'inputText: Faulhorn'
  picture look-17-search 5000
  step 'pressKey: Enter'
  picture look-18-found 8000
  tap 'Save place' Note
  tap Save
  picture look-20-place 5000
  tap Close
  tap Places 'Been there.*'
  tap 'Favourites, [0-9]+' 'Edit list Favourites'
  picture look-21-photos 5000
  tap 'Faulhorn.*' Directions # Opens the page and moves the map.
  picture look-21-place 5000
  tap Edit Note
  picture look-21-place-edit
  tap Back Directions
  tap Back 'Been there.*'
  tap 'Favourites, [0-9]+' # Closes the list.
  picture look-22-closed 2000
  tap Close
  picture look-23-closed 3000
  tap Settings 'Black map'
  tap 'Black map'
  tap Close
  picture look-24-black 9000
  tapAll
  echo 'Routes:'; db 'SELECT name FROM routes'
  echo 'Hikes:'; db 'SELECT name, status FROM hikes'
  # A tap can miss without an error, so look at what was saved.
  [ "$(db 'SELECT count(*) FROM hikes WHERE endedAt IS NOT NULL')" -gt 0 ] || { echo '##[error]No hike was recorded and finished.'; failed=1; }
  batteryLog
  points 'At the end'
  [ "$(db 'SELECT count(*) FROM trackPoints')" -gt 0 ] || { echo '##[error]The hike has no point, although the position was known.'; failed=1; }
  [ "$(db "SELECT count(*) FROM routes WHERE name LIKE '2%\_%' ESCAPE '\'")" -gt 0 ] || { echo '##[error]The route has no name with a date.'; failed=1; }
  errors 15m
  alive
  exit $?
fi
if [ "$test" = pins ]; then
  # The map starts with the phone in the middle at zoom 13, where 1 % of the width is about 26 m and 1 % of the height about 57 m.
  pin() { db "INSERT INTO places (id, listId, name, note, lat, lng, createdAt) SELECT 'pin$1', id, 'Pin $1', '', $2, $3, 0 FROM lists ORDER BY rowid LIMIT 1"; }
  # point where name chosen: taps there, and the line on the menu has to show this place, or none for "-".
  point() {
    step "tapOn: { point: '$1', retryTapIfNoChange: false }"
    [ $# -gt 2 ] && if [ "$3" = - ]; then step "assertNotVisible: { text: '.*Favourites', optional: true }"; else step "assertVisible: { text: 'Pin $3.*Favourites', optional: true }"; fi
    picture "look-$2" 2500
  }
  checked() {
    tapAll
    ! grep 'Favourites.*WARNED' "$out/steps.txt" || { echo '##[error]A tap on the map did not choose the right place.'; failed=1; }
  }
  spots() {
    start
    # About one in eight first taps of the test tool arrives in the app already cancelled by iOS, so the first one goes nowhere.
    point '50%,72%' "$1-0-before"
    point '70%,50%' "$1-1-first" 0
    point '30%,50%' "$1-2-next" 1
    point '30%,50%' "$1-3-again" -
    point '50%,30%' "$1-4-third" 2
    point '50%,25%' "$1-5-its-name" -
    point '66%,50%' "$1-6-beside" 0 # 16 points from the middle, just outside of the symbol.
    point '66%,50%' "$1-7-beside-again" -
    point '65%,50%' "$1-8-farther" 0 # 20 points
    point '50%,72%' "$1-9-elsewhere" -
    point '30%,50%' "$1-10-last" 1
    point '30%,87%' "$1-11-line" # Opens the page.
    checked
  }
  # Every tap on a place adds one point to the plan, and one on the phone's own position too. Then the third point becomes a night and is moved,
  # and after it the last one, which is no night. From the second point on, the window covers the lower half of the map.
  held() {
    step "longPressOn: { point: '$1' }"
    step "assertVisible: { text: 'Move the point.*', optional: true }"
    picture "look-$2" 2500
  }
  planned() {
    start
    tap Plan 'Plan a route'
    point '50%,50%' plan-1-here
    point '70%,50%' plan-2-second
    point '50%,30%' plan-3-next
    point '24%,21%' plan-4-last # One of the many: 46.665, 8.041.
    picture look-plan-5-route 6000
    point '50%,30%' plan-6-night
    held '50%,30%' plan-7-held
    point '66%,34%' plan-8-moved
    held '24%,21%' plan-9-held
    point '32%,14%' plan-10-moved
    checked
    ! grep 'Move the point.*WARNED' "$out/steps.txt" || { echo '##[error]A point of the plan could not be held.'; failed=1; }
    local plan; plan=$(db "SELECT value FROM settings WHERE key = 'draftPlan'")
    echo "Plan: $(echo "$plan" | jq -c '[.waypoints, .overnight]')"
    # The first two points are where they were, the third one is farther east and south, and the last one is farther east and north. One night.
    echo "$plan" | jq -e '(.waypoints | length == 4 and .[2][0] > 8.0505 and .[2][1] < 46.6600 and .[3][0] > 8.0415 and .[3][1] > 46.6655) and (.overnight == [2])' > /dev/null ||
      { echo '##[error]The points of the plan are not where they were moved to.'; failed=1; }
  }
  again() { xcrun simctl terminate "$phone" "$id"; sleep 2; "$@"; xcrun simctl location "$phone" set 46.6500,8.0500; xcrun simctl launch "$phone" "$id" > /dev/null; sleep 20; }
  few() { pin 0 46.6500 8.0569; pin 1 46.6500 8.0431; pin 2 46.6603 8.0500; }
  # A grid around them, none closer than 50 points.
  many() { for i in $(seq 0 199); do pin "more$i" "$((46593 + i % 20 * 6))e-3" "$((8023 + i / 20 * 6))e-3"; done; }
  # Only knows where it is after something asked for it once. The map starts there the next time.
  start
  tap 'My position'
  picture look-start 9000
  tapAll
  again few
  spots few
  again many
  echo "Places: $(db 'SELECT count(*) FROM places')"
  spots many
  again true
  planned # Last, because an unfinished plan comes back after a restart.
  errors 15m
  alive
  exit $?
fi
if [ "$test" = power ]; then
  app_pid=$(pgrep -f 'HikingApp.app/HikingApp' | head -1)
  used() { ps -o time= -p "$app_pid" | awk -F: '{ s = 0; for (i = 1; i <= NF; i++) s = s * 60 + $i; print s }'; }
  switches() { top -l 1 -pid "$app_pid" -stats idlew,csw 2>/dev/null | tail -1 | tr -d '+'; }
  # What runs again and again, for example at every frame, although nothing changes? With the number of samples out of 10,000.
  often() {
    sample "$app_pid" 10 1 -mayDie -file "$out/often.txt" > /dev/null 2>&1
    echo "OFTEN $1:"
    sed -n '/^Call graph/,/^Total number/p' "$out/often.txt" | grep -iE '\[MLN|displaylink|display_link|render|timer|heading|observer|animat|drawable|dispatchEvent|Thread_' | grep -v '??? ' | cut -c1-190 | head -60
  }
  # work what: in two minutes, how long the processor was busy for the app, and how often the app woke it up.
  work() {
    sleep 15
    local before woken; before=$(used); woken=$(switches)
    top -l 2 -s 110 -pid "$app_pid" -stats pid,cpu,idlew,csw,power > "$out/top.txt" 2>/dev/null &
    sleep 120
    awk -v a="$before" -v b="$(used)" -v what="$1" 'BEGIN { printf "WORK %s: %.2f s in 120 s, %.2f %%\n", what, b - a, (b - a) / 1.2 }'
    echo "  woke up, switches, power: $(tail -1 "$out/top.txt")"
    awk -v a="$woken" -v b="$(switches)" 'BEGIN { split(a, x, " "); split(b, y, " "); printf "  each second: woke up %.1f times, %.1f switches\n", (y[1] - x[1]) / 120, (y[2] - x[2]) / 120 }'
  }
  # Who is busy? Waiting does not count.
  who() { sample "$app_pid" 20 1 -mayDie 2>/dev/null | sed -n '/Sort by top of stack/,/Binary Images/p' | grep -vE 'mach_msg|kevent|__psynch|semaphore|workq_kernreturn|__ulock' | head -25; }
  behind() { xcrun simctl launch "$phone" com.apple.Preferences > /dev/null; }
  work 'map, no recording'
  often 'map, no recording'
  behind; work 'behind, no recording'
  xcrun simctl launch "$phone" "$id" > /dev/null; sleep 5
fi
tap Record Hike
tap Hike 'Show the recording'
tapAll
sleep 8
show 2-recording
if [ "$test" = power ]; then
  app_pid=$(pgrep -f 'HikingApp.app/HikingApp' | head -1)
  work 'map, recording, stands'
  often 'map, recording, stands'
  long() { walk 46.6500,8.0500 46.7300,8.0500; }
  long; work 'map, recording, walks'
  behind; sleep 5; work 'behind, recording, walks'
  work 'behind, recording, walks, again'
  who
  points 'after that'
  xcrun simctl location "$phone" clear; xcrun simctl location "$phone" set 46.6700,8.0500
  work 'behind, recording, stands'
  who
  batteryLog
  alive
  exit $?
fi
points 'started'

walk 46.6500,8.0500 46.6550,8.0500 # 556 m, almost 4 minutes
sleep 5
xcrun simctl launch "$phone" com.apple.Preferences > /dev/null
for i in 1 2 3 4; do sleep 60; points "walking, minute $i"; done
since 5m
for i in 2 4 6 7; do sleep $(( i == 7 ? 60 : 120 )); points "resting, minute $i"; done
since 12m
echo 'GPS requests:'
grep -iE 'accuracy|startUpdating|stopUpdating|ActivitySession|SignificantLocation' "$out/log.txt" | cut -c1-260 | sort -u -k4 | head -40
walk 46.6550,8.0500 46.6590,8.0500 # 445 m, 3 minutes
for i in 1 2 3; do sleep 60; points "walking again, minute $i"; done
xcrun simctl launch "$phone" "$id" > /dev/null
sleep 5
show 3-later
points 'app open again'
batteryLog
db "SELECT time(t / 1000, 'unixepoch', 'localtime'), round((lat - 46.65) * 111195), ele FROM trackPoints" | awk 'NR % 5 == 1' | head -60

# Back on the same path, but GPS is off by 5 m to the side. Once the hike is over, both are one line, see src/lib/sameWay.ts.
walk 46.6590,8.0500655 46.6550,8.0500655
sleep 185
points 'back again'
start
tap 'Show the recording' Finish
tap Finish Cancel
step "tapOn: { point: '69%,54%' }" # "Finish" in the question. The window behind it has the same button.
tapOnce back || { echo '##[error]The hike could not be finished.'; failed=1; }
for _ in $(seq 12); do [ "$(db 'SELECT ground FROM hikes')" = 2 ] && break; sleep 5; done
show 4-finished
# In the middle of it: whether that was on the way back, how many points, and how far east GPS and the line are.
db "SELECT t > (SELECT t FROM trackPoints ORDER BY lat DESC LIMIT 1) AS back, count(*), avg((gpsLng - 8.05) * 76340), avg((lng - 8.05) * 76340)
  FROM trackPoints WHERE lat BETWEEN 46.656 AND 46.658 GROUP BY back" | tee "$out/back.txt"
awk -F'|' '{ gps[$1] = $3; line[$1] = $4 } END {
  printf "There and back, GPS was %.1f m apart, and the line is %.1f m\n", gps[1] - gps[0], line[1] - line[0]
  exit !(gps[1] - gps[0] > 3 && (line[1] - line[0]) ^ 2 < 2)
}' "$out/back.txt" || { echo '##[error]The same way there and back is not one line.'; failed=1; }
errors 40m
alive
