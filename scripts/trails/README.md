# Trail files

`TrailTiles.java` turns the data of [BRouter](https://github.com/abrensch/brouter) (OpenStreetMap, ODbL) into small squares, with which the app finds a
way by itself. `src/lib/trails.ts` reads them. Every way already has its cost from the profile `hiking-mountain` with `path_preference=3`, the same
that the app asks brouter.de for. Another preference needs new files.

`climbs.mjs` then adds how many metres each way goes up and down, with heights from [Mapterhorn](https://mapterhorn.com/attribution). What a metre up costs is decided
in `src/lib/trails.ts` (`UP`, `DOWN`), so changing that needs no new files. brouter.de does not count climbs with this profile.

Needs Java 17 or later, 13 GB of memory and about 3 minutes for two of the large squares below.

```bash
git clone --depth 1 https://github.com/abrensch/brouter
mkdir -p classes data out
javac -nowarn -d classes $(find brouter/brouter-{util,codec,expressions,mapaccess,core,server} -path '*/src/main/java/*' -name '*.java')
javac -nowarn -cp classes -d classes scripts/trails/TrailTiles.java
# 5 by 5 degrees each: Switzerland and around it, Austria up to 15 degrees east and north-eastern Italy
for square in E5_N45 E10_N45; do curl -fo data/$square.rd5 https://brouter.de/brouter/segments4/$square.rd5; done
java -Xmx13g -cp classes TrailTiles data brouter/misc/profiles2 out
# The same for bikes, with the profile `trekking`. The last word also makes one-way streets cost more in the wrong direction.
java -Xmx13g -cp classes TrailTiles data brouter/misc/profiles2 out-ride ride
# Node 22.18 or later. Loads one height tile per square the first time, about 250 MB, and takes about 15 minutes. It goes on where it stopped.
node scripts/trails/climbs.mjs out heights result
node scripts/trails/climbs.mjs out-ride heights result/ride
```

- The result is 200 MB for these two, in 2,296 files `11/x/y.bin`. Half of them are smaller than 69 KB. They belong on a website that lets others read
  its files, such as GitHub Pages, but in a repository of their own. The app looks at `hiking-trail-planning` of the same owner, or at `TRAIL_FILES=https://…`
  (`app.config.js`).
- The ones for bikes are as large again, and the app looks for them in `ride/11/x/y.bin`. Runs use the same files as hikes, with other costs (`TASTES`).
- Where there is no file, the app asks brouter.de. An area without any way still has a file, so that the app does not ask in vain.
- Always make all areas in one go. Each connected piece of the network has a number, and it must be the same in all files.
- Run it again about twice a year. The iPhone app loads a square again when it is older than 60 days.
- Left out: ferries, ways that are forbidden on foot, closed gates unless a marked hiking route goes through, and loose pieces shorter than 2 km.
