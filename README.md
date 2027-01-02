# Hiking App

Plan day trips and multi-day routes along trails, be guided along them, record hikes, runs and rides, save places, and look up trains and
buses. For iPhone (and Android), with a web version for planning at the computer. Built with Expo, React Native
and MapLibre. There is no account and no server: data stays on
your devices, which sync directly with each other.

## Install on an iPhone

You need a Mac with [Xcode](https://apps.apple.com/app/xcode/id497799835) 26.4 or newer and [Node.js](https://nodejs.org) 22 or newer.

1. Open Xcode once so that it can install its iOS components. Add your Apple ID under Settings > Accounts.
2. Connect the iPhone by cable and turn on Settings > Privacy & Security > Developer Mode.
3. In this folder, run:

   ```sh
   npm install
   npx expo prebuild --platform ios
   open ios/*.xcworkspace
   ```

4. In Xcode, select the project, then Signing & Capabilities, and choose your team. If the bundle identifier is taken,
   change `bundleIdentifier` in `app.json` and run the prebuild command again.
5. Install the finished app:

   ```sh
   npx expo run:ios --device --configuration Release
   ```

With a free Apple ID the app stops opening after 7 days. Run step 5 again **without deleting the app**, and your data stays.
Deleting the app deletes the data, so export a backup in Settings now and then.

After an update, export a backup, then run `npm install` and `npx expo prebuild --platform ios --no-clean` before step 5. Otherwise, new permissions and the encryption are missing. Without
`--no-clean`, Expo makes the `ios` folder anew, and you have to choose your team again.

## Your data is encrypted

- **On the phone**, the database is encrypted with [SQLCipher](https://www.zetetic.net/sqlcipher/) (AES, 256 bits), and each photo of a place on its own. The app makes the key at its first start and
  keeps it in the keychain of the phone. There is no password. Data of an older version is encrypted at the first start: into a copy, which has to be the same in every table before it takes the place of
  the old file.
- **Before you change your phone**, export a backup or sync with the new one. The key moves along when you copy one iPhone directly to the next, but not with a backup in iCloud.
- **In the browser**, the data is encrypted too (AES-GCM), with a key that no website can read. This helps against someone who copies files off the computer, not against someone who
  opens the page in your browser. Safari protects this key with the keychain, other browsers keep it in their own folder. It needs https or localhost.
- **Not encrypted:** exported backups and GPX files, so that every app and device can read them, and what comes from the internet: map images, saved maps with the name of their route, and trails.
- Settings, Your data says whether it worked, and why not if it did not.

## Web version

```sh
npm install
npm run web          # try it at http://localhost:8081
npm run build:web    # writes the finished site to dist/
```

To host it on GitHub Pages, make the repository public and choose Settings > Pages > Source > GitHub Actions. Each push to
`main` then publishes the site. Anyone with the address can open the app, but everyone only sees the data in their own browser.

`dist/` can also go on any other static web host. Unknown paths must lead to `index.html`, and it needs https (or localhost) for the
camera. It plans, imports, exports and syncs, but does not record: browsers stop when the screen turns off. The data lives in
that browser under that address. Safari deletes it after 7 days without a visit unless the site is added to the Dock or home
screen, so sync or export regularly.

The map always fills the window. At its top right are a north arrow, which turns a rotated map back, and a button that shows and
follows your location. The menu is one line at the bottom left: settings, places, hikes, plan and the search. What you choose opens in a
window that stands on the menu, and its word is lit. All windows have the same height at first. Maps and layers are in Settings: a small picture of every map, and a
switch for every layer.

**There is only one window at a time**, and the way around is always the menu, or a button inside the window:

- A second click on the lit word closes the window. The x closes it too, and takes a place or a hike off the map.
- "‹" leads from a page to its list, and from editing back to reading.
- Swipe the title of a window down, or drag it with the mouse, and the map is free: a place, a route, a hike or the plan is then one line
  on the menu, and a tap on that line opens it again.

A place or a hike in a list opens its page, and the map moves to it. The page is for reading. "Edit" changes the name, the note, the list of a
place or the points of a route, and deletes it. A place on the map shows its name and one line on the menu, which opens the page. An open
window stays as it is meanwhile. A second tap on the symbol hides the name.

Every list of places is one line. A tap on it opens the list and closes the one that was open, and the app remembers which. Each place shows how it looks from above, about 400 m wide, or the
symbol of its list where no photo could be loaded. "Edit" beside the title of the open list changes it right there: its name, icon, color and place in the order. Tick some of its places to move them to another list or delete them. There is nothing to save.

Hold a place, a route or a hike in a list, and "Edit" and "Delete" appear at the end of its line. Holding the title of a list edits the list. On a computer, the
right mouse button does the same, or the three dots that appear when the mouse is over a line.

The page of a hike or a route has its places as the title and the day below. A route of several days shows its totals and all days at a
glance, and a tap on a day shows more. Two lines are for the time before you leave, because they need the internet: saving the map (on the phone) and looking for
closed trails. "Start walking" and "Other way round" stay in view below.

The profile has the colors of the line on the map: blue for paths, yellow for gravel, grey for asphalt and pink where the ground is not known. Its dots are the points of
the route, with their names below where there is room. The small one in the list is always drawn to the same scale, so a flat route looks flat.

On a computer, a window stands beside the map and takes the height it needs. On a narrow screen, a page covers at most half of the height at
first, a list a bit more. There, the button with an arrow on top of every window makes it as tall as the screen, and lower again. In the
iPhone app, there are only gestures for that: the window follows your finger, wherever in it you start. Swipe up to make it tall, then its
content scrolls. Swipe down to make it lower again (in the content, pull at its beginning), and once more to make it small. Swiping a small
window up opens it, and swiping the banner of a recording up shows its numbers.

All planned hikes are on the map, in blue, a bit see-through next to the opened one. "On the map" above the list turns them off, and
the recorded ones on, in orange. A tap on a line opens it.

The search opens a field and lists what fits while you type: first your own places, routes and hikes, which also works offline, then
summits, huts, passes, lakes, villages and stops, the ones near the middle of the map first. It also finds words in the notes of your places. Enter also asks OpenStreetMap and goes
straight there if only one place has that name. Coordinates such as `46.6749, 7.9993` work too.

On the phone, the menu ends with a circle that records. It is grey, and red while a hike is recorded or paused. As long as the hike lasts, a slim banner above
the menu shows time, kilometres and metres climbed in red, whatever else is open. Along a route, each has the total of the route next to it:
`1:12/2:56`, `1.2/6.0 km`, `↑ 120/592 m`. The total time is the time so far and what the rest takes at your own pace. The circle or the banner
switches between the map and a screen with only numbers: average speed without breaks, ascent, descent, altitude,
what is left of the route, pause, finish, and the way back.

**Hike, run or ride:** a tap on the grey circle asks for that, and the answer starts the recording. The screen with the numbers can change it on the way, and "Edit" on
the page of a finished one does too. A run shows the pace right now and on average, a ride the speed right now, on average and the highest. "Right now" is the last half minute,
and the highest speed has to last for ten seconds. The list has a filter as soon as there is more than one sport. Routes are still planned for hikers.

A route you are planning stays, whatever else you open, even after a reload, until you save or close it. It waits behind the other window
without growing, and a blue dot at "plan" says so. A tap on "plan" brings it back. Made small, its line shows the distance and has Undo and
Layers, for planning with the map in view.

The page of a finished hike shows distance, ascent, descent, the time from start to finish, how much of it you were moving and paused, your pace in
minutes for a kilometre, and the average speed, both while moving and in total. "Paused" is every stop, not only the button.

New routes and finished hikes are called after their day, start and end, such as `20261224_Grindelwald-Faulhorn`. A round trip has no
end in its name. You can change the name at any time.

A page with unsaved text asks before it closes.

It follows the bright or dark mode of the device, unless Settings > Appearance says otherwise. The font is
Helvetica in a thin weight, and Georgia for titles and the words of the menu. Both come with the device, so nothing is loaded for them.

## Ground

With "Follow trails" on, the plan and the saved route show how much is path, gravel and asphalt, and which types of ways it uses.
Routes prefer paths to gravel, and gravel to asphalt, if the way round is short. The line on the map has the same colors: blue for path, yellow for gravel, gray for asphalt and pink where nothing is known. This
comes from OpenStreetMap. Where nobody entered the surface, the type of way decides: a track counts as gravel, a road as asphalt
and a trail as path. Routes saved before this existed show it after "Edit points" and
saving again. Imported routes do not show it.

## Finding the way

- The app finds the way between two points by itself (`src/lib/trails.ts`), which takes less than a second. It loads the network of trails in squares of
  about 13 km, mostly smaller than 100 KB. The phone keeps them for the next time, so planning in the same area works without a connection.
- `scripts/trails` makes these files from the data of [BRouter](https://github.com/abrensch/brouter), with the same rules as its server, so nearly all routes are the same. They reach
  from 5 to 15 degrees east and from 45 to 50 degrees north: Switzerland, southern Germany, most of Austria, northern Italy and eastern France.
- **Hike, run or ride:** the choice at the top of the plan window changes the way and the time. A run stays off hard ground, steps and stony trails where it can. A ride has files of its own, made for
  touring bikes: 85 % the same way as the server finds, with three quarters on hard ground.
- Elsewhere, or if the files cannot be loaded, it asks brouter.de, one section at a time. That server is free, often busy, and then takes many seconds.
- Where only a very long detour leads on, for example across a glacier, the section stays a straight line, and the plan says so.
- **Moving a point:** hold it until it grows, then tap its new spot. In the browser it can also be dragged, at once with the mouse. Only the sections
  next to it are looked for again, a night there stays, and "Undo" puts it back.

### Walking time

Without breaks, like the official times in Switzerland: 13 minutes for a kilometre, 10 for 100 m up and 3 for 100 m down. The official formula counts each slope on its
own (`hikingTime` in the [map viewer of swisstopo](https://github.com/geoadmin/web-mapviewer)). This comes close to it: on 17 stages of SwitzerlandMobility it is 4 % too short
to 5 % too long. DIN 33466, which the app used before, was 17 to 43 % too long there. During a hike, the app adapts the time to your own pace. The sunset warning adds a quarter for breaks.

Along a route, a run starts with 6.5 minutes for a kilometre and for 100 m up, and a ride with 18 km/h and 6 minutes for 100 m up. These are rough guesses. After the first
kilometre or so, your own speed counts.

### Compared with other planners

Stage 11 of the Via Alpina from Grindelwald to Lauterbrunnen, with the same four points in each of them (30 December 2026):

| | Length | Up | Down | Time |
| --- | --- | --- | --- | --- |
| Official | 20 km | 1150 m | 1400 m | 6:40 |
| This app | 19.8 km | 1161 m | 1398 m | 6:55 |
| GraphHopper | 20 km | 1150 m | 1386 m | 6:23 |
| OsmAnd | 19.9 km | 1150 m | 1385 m | 7:23 |
| Mapy.com | 19.9 km | 1155 m | 1396 m | 8:05 |

## Import from Google Maps

At takeout.google.com, choose both "Saved" and "Maps (your places)". Places > Import from Google Maps reads that ZIP, or a CSV or JSON file
out of it. Every Google list becomes a list in the app, and a place that is in several is in all of them. Importing again adds only what is new.

Starred places come with their exact location. The other lists only hold links, whose codes are up to a few kilometres off. Such places are
saved at once and shown pale on the map. "Find N places" then asks OpenStreetMap for the name around that spot, one per second, while you do something else.
What it cannot find stays pale, with a link to Google Maps and "Move on the map" to set it by hand.

## Our own map

"Hiking map" is the map at first. It looks like the Swiss national map, also outside of Switzerland: `src/lib/hikingMap.ts` draws it on the device
from open vector data, so colors and line widths are ours. All lines are thinner than in the original, roads by 40 %
(`THINNER` changes them all at once), and rocks are grey. Below zoom 12, roads run through tunnels without a gap. Below zoom 7, only motorways are
shown and below zoom 6 no roads, because the data only has loose pieces of them there.

| Where | Contour lines | Rocks |
| --- | --- | --- |
| Switzerland and its border ranges | swisstopo | swisstopo, the original drawing |
| Germany | basemap.de | our tiles (Alps) |
| Austria | basemap.at, every 20 m from zoom 14 on | our tiles |
| France | IGN from zoom 14 on, below that our tiles every 100 m (Alps) | our tiles |
| Italy | our tiles | our tiles |
| Elsewhere | [VersaTiles](https://versatiles.org/sources/), every 50 m, every 100 m below zoom 13 | none |

Everything else is OpenStreetMap from [OpenFreeMap](https://openfreemap.org), the shading comes from Terrain Tiles. OpenFreeMap leaves most
houses and trails out below zoom 14, so at zoom 13 they come from swisstopo, basemap.de and, for trails in the rest of the Alps and in Italy, our tiles.

- **"Black map"** is the same map in white and grey on black, for a screen that gives little light: `src/lib/blackMap.ts` makes it from the layers of the
  hiking map, so a new layer there needs a line in `LINES` or `LEFT_OUT`. Lines differ by tone and width, paths are white. It has no rocks, parks and small
  symbols. Mountains only get light, no shadow, and a black mesh above it (`mesh` in the symbols) leaves fine pixels.
- The map only asks the services that have something near what it shows (`src/lib/mapAreas.ts`), and chooses again when another country comes into
  view. An empty answer is an error, which the phone does not keep, so it would ask again each time.
- `public/map` holds letters and symbols. The web version brings them along, and the iPhone app loads them from there.
- Our tiles for zoom 12 and 13 are 443 MB, so they have a repository of their own, `hiking-map`, with its own website. Without it, the map lacks contour
  lines in Italy, rocks outside of Switzerland, and some trails at zoom 13.
- `app.config.js` takes both addresses from the owner of the git remote. `MAP_FILES=https://…/map` and `MAP_TILES=https://…` set others.
  Build with `npx expo export --clear` after a change, because Expo keeps the old addresses in its cache.
- `scripts/map` makes these files, see `download.py`. Rocks are strokes along the upper edge of steep faces, more of them on the shaded side.
- Heights for our tiles: TINITALY 1.1 (INGV, CC BY 4.0) in Italy, RGE ALTI (IGN) in France, Terrain Tiles elsewhere. Rocks and trails: Overture Maps.
- OpenFreeMap allows saving up to 3,000 tiles at once. Its address without a date (`planet/latest`) has to stay, because a saved map
  would be lost with the next weekly update otherwise.

## Official maps

"Official maps" in Settings shows the topographic map of the country in the middle of the map, drawn by its own survey. `src/lib/officialMaps.ts` has one entry for each:

| Area | Map | Can be saved |
| --- | --- | --- |
| Switzerland, Austria, France with its islands overseas | swisstopo, basemap.at, Plan IGN | yes |
| Bavaria, Baden-Württemberg | Topographic maps 1:100,000, 1:50,000 and 1:25,000 | yes |
| Rest of Germany | basemap.de, without contour lines | yes |
| Spain with the Canary Islands, Czechia, Netherlands, Norway without Svalbard | MTN, ZTM, TOPraster, Norgeskart | yes |
| Belgium, Estonia (without contour lines) | CartoWeb, Eesti kaart | no, licence not found |
| Croatia, only in the iPhone app | TK25, TK100, TK200 | no, licence not found |
| USA with Alaska and Hawaii, Canada | USGS Topo, Toporama | yes |
| Japan, Taiwan | GSI, EMAP5 | no |
| Queensland, New South Wales, Tasmania | Topographic maps of these states | yes |

- From far away it is TopPlusOpen, a map of the whole world by the German survey. Where there is no official map, it is OpenTopoMap.
- Only one service is asked at a time. Like the satellite map, the map loads again when another country comes to its middle, and beyond a border it can be empty.
- `assets/official-areas.json` holds the borders, from Natural Earth and from BKG (VG250, dl-de/by-2-0). `scripts/map/official_areas.py` writes them.
- **A new map** needs a service without a key that has images in Web Mercator or a WMS that draws them, an entry in `OFFICIAL`, and its area in the script. The website also needs the
  header `Access-Control-Allow-Origin`.

## Public transport on the map

Settings > Public transport shows stops with a symbol for trains, cable cars, boats, trams and buses. Trams and buses only appear
from zoom 13.5 on, because they would cover the map. A tap on a stop shows the next departures and draws where its lines go. A tap
on a line shows it alone, with all its loaded times. "Plan from here" starts a route at the stop, and while planning
"Add to route" adds it.

Zooming out shows the railway network, with main lines thicker. It fades out between zoom 12 and 13, where the maps show the
tracks themselves, and steps back while the lines of one stop are shown.

- The network is a file in the app, `assets/railways.json` (0.8 MB), so it needs no service, works offline and cannot be busy. The
  web version loads it when the layer is on and the map shows a larger area. It reaches from England and northern Spain to
  Budapest, and from Rome to the south of Denmark. `scripts/railways.py` builds it from [Overture Maps](https://overturemaps.org), which uses
  OpenStreetMap: tracks next to each other become one line, and lines with a second track count as main lines. Tracks that are only
  for freight or out of use are left out as far as the data tells. Run it about once a year. It downloads about 8 GB.
- Everything else comes from [Transitous](https://transitous.org), a free service run by volunteers that brings together the open
  timetables of many countries. It is only for open source apps without commercial use, and wants a visible link to its
  [sources](https://transitous.org/sources/). The panel of a stop has that link, so keep it.
- To go easy on the service, stops load in fixed squares, one after the other, and stay in memory: large squares without trams and
  buses, small ones with everything. A stop loads one list of departures, and again every 2 minutes while it is open and
  visible, and at most 10 trips for the lines. Nothing loads while the layer is off.
- Live delays only show where a country offers them. Swiss rack railways have the symbol of a train, since the timetable does not
  tell them apart from funiculars.
- `lib/stops.ts` reads the answers, `services/useStops.ts` loads them, and `services/useSquares.ts` is shared with the Wikipedia layer.

## Wikipedia

Settings > Wikipedia shows a dot for every article about a place in view. A tap shows its beginning, and while planning also adds the
place to the route. Longer articles come first, zooming in shows more. Stations, airports, schools and administrative areas are
left out (`SKIPPED` and `STATION` in `lib/wikipedia.ts`). Articles come in English, German, French or Italian, and need a connection.

## Sync

Settings > Sync on both devices, in the same Wi-Fi or on the hotspot of the phone. One shows a code, the other scans it or types its ten
letters. Then the devices connect directly over WebRTC, encrypted. Entries merge by last change, deletions included.

To connect, each device needs the network addresses and the key fingerprint of the other. They go through ntfy.sh, a free service for short
messages, encrypted with a key made from the code (`src/services/relay.ts`). That service takes no messages from
other websites, so a browser only listens: show the code in the browser and scan it with the phone. Without internet, or if a browser scans,
the second device shows a code too, and the first scans it.

## Navigation

- "Start walking" on a route, or on one day of it, records the hike and guides along the line. No connection is needed.
- It shows distance and climb left, arrival at your own pace, the next km, bends, saved places ahead, and a sunset warning.
- **One notification only: "You left the route. It is 120 m to your left."** It comes once you walked on for 60 m, more than 50 m off the line (more with poor signal), and only
  while the phone is locked or shows another app. With the screen locked this takes up to a minute or two. It goes away by itself when you are back, and there is at most one in
  ten minutes. Parts of a plan that are only straight lines never raise it. If notifications are not allowed, the recording screen says so.
- "Guide me back" leads back along the walked track.
- **The route can be changed on the way:** "Change route" opens it as a plan, with a point where you are. "Follow" goes on along the new line. What
  you walked still counts. Without a route, "Plan a route" starts where you are.
- The walked line lies on top of the planned one, which is slightly transparent.
- Bends come from the shape of the line, not from junctions or signs.

## Battery

**The goal: at most 5 % of the battery per hour**, for the whole phone, with a track that is exact to about 3 m. Whether it is reached shows only the battery log of a real hike.

There is one way to record, without any choice. Two things stay on, and everything else sleeps:

- **GPS at its best, from the start to the end**, with one setting that never changes: not with the battery, not while you stand still. A modern GPS chip needs little. What costs more is
  waking up the phone all the time.
  On a hike, iOS is not told that it is a workout: Apple names [hikes and walking](https://developer.apple.com/videos/play/wwdc2020/10660/) as "other navigation", which is
  [not tied to paths](https://developer.apple.com/documentation/corelocation/clactivitytype/othernavigation). Runs are workouts for Apple.
- **A small recorder in Swift** (`modules/background-session`) that collects the positions, one every 3 m. With the screen off, the rest of the app sleeps and takes them in every 2 minutes, or
  every minute with a route. With the phone locked, all of that takes about 2 seconds of computing per hour, so points closer together cost next to nothing.
- While the app is open, the map and the numbers are drawn again when you moved by 4 points of the screen, or by 12 m. On a map from further away, every 3 m would change nothing that you can see.
- The barometer is on for one value every 20 seconds, at a moment when the phone is awake anyway. The steps come from the counter that the iPhone runs all day.
- No other request for the location runs beside it, so nothing searches for Wi-Fi or mobile masts.

What you can do yourself matters more than all of that: lock the phone while you walk, and turn on airplane mode where the reception is poor. Besides:

- The numbers of a recording show the use per hour as soon as it is known.
- During a recording, a tap on the banner unloads the map and shows only the numbers on black.
- Maps of a route can be saved in advance, so that the mobile radio stays idle in airplane mode. Up to 300 MB of maps that you
  have already seen are kept. Extra map layers are off by default.
- Lines of all hikes on the map are simplified to 4 m, read once, and drawn once. Of the track that is being recorded, only the last 50 to 100 points
  are drawn anew at every step.
- **During a recording, the phone itself answers what the map asks about tiles that it already has** (`MapRequests`, beside the recorder in Swift). The map shows them at once, but it also
  asks whether they are still the same: some at every look, others whenever the time is over that their service allows, which is only 10 minutes for our own. Every question wakes the
  mobile radio. The answer is "yes, ask again tomorrow". After the hike, the map asks as before. With the phone locked or another app in front, the map library loads nothing anyway.
- Our own map only asks the services of the countries in view. At 12 places in five countries, that took 494 requests to 353, and the ones
  without any answer from 156 to 15.
- Names on the map appear at once. Fading them in would draw the whole map up to nine more times after a step.
- On the phone, the interface is true black, without shadows, and the only animation is a window that grows after a swipe (0.2 seconds), the map is bright, so that less screen brightness is enough outside (it can be dimmed for the dark), and nothing is drawn
  more than 60 times a second, the map 30 times while a finger moves it. Otherwise it only looks 5 times a second whether there is something new to draw, because that alone
  was nearly all that an open map computed.
- Every hike shows roughly how much battery the phone used. Its battery log says where it went: how many percent with the phone locked and with the map in view, how much mobile data the whole
  phone used in each, how bright the screen was, and how long the app computed. What Apple offers to apps has steps of 5 % [since iOS 17](https://developer.apple.com/forums/thread/732903). So the
  app reads the level in steps of 1 % with functions of the iPhone that Apple does not allow in the App Store. If they give no answer, the steps are 5 % again.

### The track

Each position of GPS is some metres off. Joined as they are, they make a zigzag. So the line is made in four steps.

**First, which positions count** (`lib/walked.ts`). Three things would put lines into a track that nobody walked:

- **Wrong positions.** Only GPS knows how fast you are, and it measures at full seconds. A position with neither is from Wi-Fi, can be 50 m off, and never counts. Neither does one that is rougher than 50 m.
  One that jumps away needs a second one that agrees: when nobody could have moved that fast, and the phone itself does not say that it did.
- **Standing still.** GPS moves around for as long as you sit there, above all under a roof. So a position only counts if the person moves: the phone says a speed of at least 0.6 m/s four times in a
  row, and is sure of it, or there were 20 steps in half a minute. If GPS is sure of its speed, 10 steps are enough: otherwise, someone on a steep climb who passes the
  same spot again on hairpins would seem to have sat there. Whoever is suddenly less than a third as fast as just before, and slower than 0.8 m/s, has stopped: GPS measures that at once, the step
  counter notices it half a minute later. After a minute of rest, a position also has to be 15 m and twice its inaccuracy away. The others are held back. If they show that you moved after all, they count,
  so nothing gets lost if the phone is wrong about both.
- **The start.** GPS is rough when it was just turned on, and gets more exact from second to second. While you still stand there, the track waits until it is exact to 10 m, or until you take your first
  steps, and begins with the best position so far, at the moment when you left. From the very first one, a hook would lead to your door. Everything since your first step belongs to the way. Nobody waits
  longer than three minutes.

**Then, where you really were** (`lib/clean.ts`). GPS also measures your speed and direction, and far better than places. A Kalman filter takes all of that together, runs over the track forwards and then
backwards, as usual for tracks, and finds the most likely place for each position. Rough ones count little, and those that are far off even less. Bends and hairpins stay, because the direction tells when you
turned. And a way bends by the metre, not by the second, so whoever walks slowly turns less in a second than a runner. The weaker GPS is, the more that counts, otherwise slow walks would get a zigzag again.
Whoever got less than a third of the way that their speed allows stood still in between, for example at a traffic light. Then the line goes on from the same place, without a hook. While you
record, the last 50 points still move a little. What GPS measured stays beside the line in the database, only on the device, so the line can be made anew with a better method.

**After the hike, what you walked twice** (`lib/sameWay.ts`). GPS is off to the same side for minutes, and nothing in it shows that. But on the way back, or in the next round, it is off to another side. So both lines
move to their middle, where the more exact one counts more, and the way is one line on the map. For that, they have to run beside each other for about 100 m, no further apart than GPS can be off. The legs of a zigzag path
stay apart, because they soon lead away from each other, and because the barometer says that each is higher than the one before. Two paths beside each other stay two lines if GPS can tell them apart: from about 10 m on
under a clear sky, 15 m in a light forest and 25 m in a dense one.

**And what the map knows** (`lib/onWays.ts`). The map knows where the ways are, so they count as another measurement. It looks how likely you were on which way: if it is near, goes in the same direction, and if you could get there from
the point before (a hidden Markov model, as usual for putting tracks on maps). Nothing snaps: what GPS measured stays the line, and a way moves a point by 3 m at most. Where GPS says that it is exact
to 5 m, it does nothing. The line on the map may itself be 2.5 m off, or 5 m for a street, and whoever leaves the ways stays where GPS says. Then the same way becomes one line once more, because the map moves
each direction on its own.

The last two steps run once, when the page of the hike or the list is open with a connection. They cost nothing while you record.

On imitated walks on real ways, so many of the points were within 3 m:

| | GPS, speed and direction | with the ways |
| --- | --- | --- |
| clear sky, on trails | 87 % | 87 % |
| forest, on trails | 57 % | 77 % |
| town, on streets | 48 % | 58 % |
| the way is not on the map, or there is none | 43 to 88 % | the same |
| forest, 12 m beside a way for the whole walk | 56 % | 51 % |

The last one is the price: nobody can tell from so weak a signal that it was not the way. And in a town, 3 m are not reached.

On imitated hikes there and back, on 76 km of real trails, with a map that is 2.5 m off:

| points within 3 m | the positions joined | each direction on its own | both together |
| --- | --- | --- | --- |
| clear sky | 88 % | 90 % | 97 % |
| light forest | 63 % | 75 % | 86 % |
| dense forest | 45 % | 72 % | 80 % |
| as bad as in a forest, but the phone says 5 m | 52 % | 58 % | 67 % |

One way, the last column is the same as the one before. The length is typically 0.3 to 1.4 % too short. With the positions joined, it would be 3 % too long under a clear sky and 7 % in a light forest.

- "Export GPX" also writes what GPS measured at each point (`app:gps`), so that the line can be checked. Other apps skip that.
- The numbers of a recording show how exact GPS is right now.
- The map shows you at the end of the line. Right after a stop, it is not sure for some seconds that you go on. Then it shows where GPS says you are, and the line follows.

A hike and a run have a point every 3 m, a ride every 6 m, so that hairpins stay and the distance is right. The weaker GPS is, the further they are apart, up to 5 and 10 m, because what is between
them is then mostly a mistake. With the screen off and a route, positions are handed over every minute on a hike, every 30 seconds on a run and every 15 on a
ride, so that a wrong turn is noticed after about the same distance. The steps need the permission "Motion & Fitness". Without it, only the speed tells if you move.

`tests/replay.test.ts` records whole hikes, runs and rides on an imitated iPhone and compares them with the way that was really walked. With a clear sky, half of the points are within 1.8 m and 9 of 10
within 4 m, and the length is at most 4 % off. At a normal pace, 9 of 10 pieces of the line point less than 15° beside the way, half of what they did without the second step. Breaks in a hut make it at most 1 % longer, and a run
between houses has no hooks at the traffic lights.
In a forest and between houses, GPS itself is off by more for minutes, and no method can know that. The noise in the test is a guess, made worse than on a real hike.

### Heights

How many metres a route climbs depends on two things: the heights, and which bumps count.

- **Heights** come from [Mapterhorn](https://mapterhorn.com), which puts together the laser surveys of many countries. A route is measured every 10 m.
- **What counts:** the real high and low points are looked for, and the differences between them are added up, as
  [OsmAnd](https://osmand.net/docs/technical/algorithms/calculate-uphill-slope) describes it. Bumps of less than 5 m do not count, 7 m on a recorded hike, whose
  points are some metres beside the trail, and 10 m with heights from GPS alone, like at [Strava](https://support.strava.com/hc/en-us/articles/115001294564).
- **How exact that is:** on 20 real routes in Switzerland and the Dolomites, the climb was at most 8 m from the one with finer heights, which come from the
  same surveys. Before, it was 12 % too high on average, and 170 m in the worst case.

GPS is far worse at heights than at positions. So the iPhone also uses its barometer during a hike, which feels a change of less than a metre. Air pressure also changes
with the weather, so the level is corrected by GPS all the time, and by the ground once the hike is finished and its page or the list of recorded hikes is open with
a connection. Then ascent, descent, the profile and the GPX file come from that. This also repairs older hikes. The barometer needs the permission
"Motion & Fitness". Without it, heights come from GPS and later from the ground. What GPS had measured stays in the database of the phone.

### Measuring it

While recording, the app notes whenever something changes: the battery level, the mobile network, and whether the map, only the
numbers, another app or nothing was on the screen. Without a change it adds a line every 5 minutes. It never wakes the phone for that, and the log holds no positions.
"Share battery log" on the page of a finished hike sends it as a text file, with the use per hour at the top. That
is measured between the moments when the level reached a new step, so it is more exact than the two levels of the hike.
It also says how many positions were good enough for the track, and how exact the phone said they were.
And it says how long the app itself computed, how often it was woken up, and which part of the battery that took. The rest went to GPS, the screen, the mobile radio and other apps.

Install the finished version for that (step 5 above, with `Release`), since the one from the Run button of Xcode uses more. Two things of the iPhone itself say more than the app can:

- **Settings → Battery → View All Battery Usage**, then a day: the share of each app, how long it was on the screen and in the background, and the level over the day
  ([Apple](https://support.apple.com/guide/iphone/understand-iphone-battery-usage-health-iphd453d043a/27/ios/27)).
- **The Power Profiler** is the exact one. It shows what the whole phone uses, as a share of the battery per hour, when its chip sleeps, and what the app causes with computing, graphics, screen and network.
  It records for up to 10 hours on the iPhone, without a cable. While the phone is charged, it shows 0 ([Apple's guide](https://developer.apple.com/documentation/xcode/measuring-your-app-s-power-use-with-power-profiler)).
  1. Settings → Developer → Performance Trace: turn it on, choose Power Profiler, and switch on the Hiking App in the list.
  2. Open Control Center, tap +, then "Add a Control", and take "Performance Trace". Tap it to start, and once more to stop.
  3. No hike is needed for it: 10 minutes locked without a recording, 15 minutes locked with one at a window, and 3 minutes with the map open.
  4. Settings → Developer → Performance Trace: send the file to the Mac with AirDrop, double-click it there, and open the result in Instruments.

## Outside services

| Service | Used for | Receives |
| --- | --- | --- |
| The official map of the country in view and TopPlusOpen, only with "Official maps" | Maps | The map area you look at |
| OpenFreeMap, swisstopo, basemap.at, basemap.de, IGN, OpenTopoMap, Waymarked Trails, our own websites (letters, symbols, own tiles, trails) | Maps, finding the way | The map area you look at |
| swisstopo, basemap.at, Province of Bolzano, IGN, AGEA, IGN of Spain, USGS, the surveys of Estonia, Japan, Taiwan and New South Wales, VersaTiles | Satellite map, one or two of them at a time. Small photos of the places in a list that is open | The map area you look at, the area around these places |
| VersaTiles | Contour lines of our own map outside of Switzerland, Germany, Austria, France and Italy | The map area you look at, or save |
| Mapterhorn | Heights | The map area of a route or a finished hike |
| Terrain Tiles on AWS | Shading of our own map | The map area you look at |
| brouter.de | Routes along trails, only where we have no trail files | The points you tap there while "Follow trails" is on |
| OpenStreetMap (Nominatim) | Searching the map after Enter or "Search further", names of routes and hikes outside Switzerland, places from Google lists | The search text, the start and end of a route or hike and some points in between, or name and rough position |
| Apple or Google, not in the web version | Searching the map if OpenStreetMap finds nothing | The search text |
| Transitous | Suggestions while you type in the search. Stops, departures and lines, only while that layer is on | The search text, the map area you look at, the stop you tap |
| geo.admin.ch | Closed trails, names of routes and hikes in Switzerland | The area around the route, the start and end of a route or hike |
| ntfy.sh | Connecting two devices for a sync | Two short encrypted messages |
| Wikipedia | History and sights, only while that layer is on | The map area you look at, the article you tap |

Only our own map, the official maps with a "yes" in their table and the satellite map of Switzerland, Austria, Italy, France, Spain and the USA
without Alaska can be saved for offline use, because of their open licences.

The satellite map shows the photos of the country in the middle of the map. Switzerland, Austria, South Tyrol, Italy, France with its islands
overseas, Spain, Estonia, the USA (2 m per pixel), Japan, Taiwan and New South Wales come from their own services. Everything else comes from [VersaTiles](https://versatiles.org/sources/): sharp photos of Germany and many other
countries of Europe, and Sentinel-2 images with 10 m per pixel of the rest of the world. That is a free service of one person, who
[asks](https://versatiles.org/terms/) not to load large areas in advance and to be told about apps that use it. If you publish your own copy
for many people, run your own server instead. `assets/photo-areas.json` holds the borders, from Natural Earth, from AGEA and from the photos
of South Tyrol. The countries from Spain on take theirs from the official maps. `scripts/map/photo_areas.py` writes the ones of Italy and of VersaTiles.

## Development

```sh
npm test            # logic tests
npm run typecheck
npm run lint
```

- `src/app`: screens. `src/components`: shared parts of the interface.
- `src/lib`: pure logic without phone APIs, covered by `tests`.
- `src/data`: the SQLite database. To change its layout, append to `MIGRATIONS` in `store.ts`. `seal.ts` encrypts it on the phone, `browserSeal.ts` in the browser.
  Screens read it with `useStore`, which reads again after every change except new GPS points. Those only reach `useTrack`.
- `src/services`: GPS recording, navigation, files, routing, heights, saved maps, stops and departures.
- Files ending in `.web.ts` replace their neighbour in the browser. Give both the same ending (`.ts` or `.tsx`).
