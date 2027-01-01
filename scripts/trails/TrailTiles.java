import btools.codec.DataBuffers;
import btools.codec.MicroCache2;
import btools.expressions.BExpressionContextNode;
import btools.expressions.BExpressionContextWay;
import btools.expressions.BExpressionMetaData;
import btools.mapaccess.OsmFile;
import btools.mapaccess.PhysicalFile;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;
import java.util.zip.Deflater;

/**
 * Makes the trail tiles, with which the app finds a way by itself: TrailTiles <folder of .rd5 files> <profile folder> <output folder> [ride].
 * See README.md next to this file. The app reads the tiles in src/lib/trails.ts, which explains the format.
 */
public class TrailTiles {
  static final int ZOOM = Integer.getInteger("zoom", 11);
  /** Loose pieces of ways that are shorter than this in total are left out, in metres. */
  static final double PIECE = 2000;
  /** How far a line may be off after leaving out points, in metres. */
  static final double TOLERANCE = 1.5;
  /** The tags that src/lib/ways.ts reads. */
  static final Set<String> TAGS = Set.of("highway", "surface", "tracktype", "sac_scale", "footway");
  static final long START = System.currentTimeMillis();
  /** For bikes instead of walking. Because of one-way streets, a way can then cost more in one direction than in the other. */
  static boolean ride;

  static void say(String text) {
    System.out.printf("%5d s  %s%n", (System.currentTimeMillis() - START) / 1000, text);
  }

  // --- Numbers that grow

  static class Ints {
    int[] a = new int[1 << 20];
    int n;
    void add(int v) {
      if (n == a.length) a = Arrays.copyOf(a, (int) Math.min(Integer.MAX_VALUE - 8, n * 3L / 2));
      a[n++] = v;
    }
  }

  /** Numbers of the nodes, by their position in the data. */
  static class Index {
    long[] keys = new long[1 << 24];
    int[] values = new int[1 << 24];
    int n;
    static int slot(long k, int size) {
      k *= 0x9E3779B97F4A7C15L;
      return (int) (k >>> 40 ^ k >>> 20) & (size - 1);
    }
    int get(long key) {
      for (int i = slot(key, keys.length); ; i = (i + 1) & (keys.length - 1)) {
        if (keys[i] == key) return values[i];
        if (keys[i] == 0) return -1;
      }
    }
    void put(long key, int value) {
      if (n * 5L > keys.length * 3L) {
        long[] k = keys;
        int[] v = values;
        keys = new long[k.length * 2];
        values = new int[k.length * 2];
        n = 0;
        for (int i = 0; i < k.length; i++) if (k[i] != 0) put(k[i], v[i]);
      }
      int i = slot(key, keys.length);
      while (keys[i] != 0) i = (i + 1) & (keys.length - 1);
      keys[i] = key;
      values[i] = value;
      n++;
    }
  }

  static final Index index = new Index();
  /** Positions in 1/100000 degrees, about 1 m. */
  static final Ints nodeX = new Ints(), nodeY = new Ints();
  static final BitSet blocked = new BitSet();
  static final Set<Long> taken = new HashSet<>();

  static final Ints from = new Ints(), to = new Ints(), kind = new Ints(), shapeEnd = new Ints();
  static final Ints shape = new Ints();
  static final BitSet granted = new BitSet();

  static final Map<String, Integer> kinds = new LinkedHashMap<>();
  /** The kind of the same way in the other direction. */
  static final Ints reverse = new Ints();
  static final Map<ByteBuffer, Integer> known = new HashMap<>();
  static final Set<Integer> grantedKinds = new HashSet<>();

  static int node(int lon, int lat) {
    long key = (long) lon << 32 | lat;
    int i = index.get(key);
    if (i >= 0) return i;
    i = nodeX.n;
    index.put(key, i);
    nodeX.add(Math.round((lon - 180000000) / 10f));
    nodeY.add(Math.round((lat - 90000000) / 10f));
    return i;
  }

  static final Pattern TAG = Pattern.compile("(\\S+?)=(\\S+)");

  static int kindOf(String name) {
    Integer known = kinds.get(name);
    if (known != null) return known;
    kinds.put(name, kinds.size());
    reverse.add(-1);
    return kinds.size() - 1;
  }

  /** The number of a kind of way: its cost for each metre and its tags. Minus one if nobody should go there. */
  static int kindOf(BExpressionContextWay way, byte[] description) {
    ByteBuffer key = ByteBuffer.wrap(description);
    Integer number = known.get(key);
    if (number != null) return number;
    way.evaluate(false, description);
    float cost = way.getCostfactor();
    String text = way.getKeyValueDescription(false, description);
    String access = way.getNodeAccessGranted() != 0 ? "+" : "-";
    float back = cost;
    if (ride) {
      way.evaluate(true, description);
      back = way.getCostfactor();
    }
    int result = -1;
    // Ferries have no "highway". The app leaves those to the server.
    if (Math.min(cost, back) < 9998 && text.contains("highway=")) {
      List<String> tags = new ArrayList<>();
      Matcher m = TAG.matcher(text);
      while (m.find()) if (TAGS.contains(m.group(1)) && (!m.group(1).equals("footway") || m.group(2).equals("sidewalk"))) tags.add(m.group());
      Collections.sort(tags);
      String forth = String.valueOf(Math.round(cost * 100)), other = String.valueOf(Math.round(back * 100)), list = " " + String.join(" ", tags);
      result = kindOf(access + (ride ? forth + "/" + other : forth) + list);
      int opposite = ride ? kindOf(access + other + "/" + forth + list) : result;
      reverse.a[result] = opposite;
      reverse.a[opposite] = result;
    }
    known.put(ByteBuffer.wrap(description.clone()), result);
    return result;
  }

  /** The squares of 5 degrees that were read, by their south-western corner. */
  static final Set<List<Integer>> covered = new HashSet<>();

  static boolean isCovered(double lng, double lat) {
    return covered.contains(List.of((int) Math.floor(lng / 5) * 5, (int) Math.floor(lat / 5) * 5));
  }

  /** Only squares that are whole. At the edge of the data, ways would be missing. */
  static boolean isWhole(int x, int y) {
    double size = 1 << ZOOM;
    for (int i = 0; i < 4; i++) {
      double lng = (x + (i & 1)) / size * 360 - 180, lat = Math.toDegrees(Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (i >> 1)) / size))));
      if (!isCovered(lng, lat)) return false;
    }
    return true;
  }

  static void read(File file, BExpressionContextWay way, BExpressionContextNode nodes) throws Exception {
    DataBuffers buffers = new DataBuffers();
    PhysicalFile data = new PhysicalFile(file, buffers, way.meta.lookupVersion, way.meta.lookupMinorVersion);
    Matcher name = Pattern.compile("([EW])(\\d+)_([NS])(\\d+)").matcher(file.getName());
    if (!name.find()) throw new IllegalArgumentException(file.getName());
    int west = 180 + Integer.parseInt(name.group(2)) * (name.group(1).equals("E") ? 1 : -1);
    int south = 90 + Integer.parseInt(name.group(4)) * (name.group(3).equals("N") ? 1 : -1);
    covered.add(List.of(west - 180, south - 90));
    for (int lon = west; lon < west + 5; lon++) {
      for (int lat = south; lat < south + 5; lat++) {
        OsmFile part = new OsmFile(data, lon, lat, buffers);
        if (!part.hasData()) continue;
        int divisor = data.divisor;
        for (int x = lon * divisor; x < (lon + 1) * divisor; x++) {
          for (int y = lat * divisor; y < (lat + 1) * divisor; y++) {
            if (part.createMicroCache(x, y, buffers, way, null, true, null) instanceof MicroCache2 cache) read(cache, way, nodes);
          }
        }
      }
    }
    data.close();
  }

  /** Reads the ways like OsmNode.parseNodeBody2. Each one is stored twice, but only once with its shape. */
  static void read(MicroCache2 cache, BExpressionContextWay way, BExpressionContextNode nodes) {
    int[] xs = new int[5000], ys = new int[5000];
    for (int i = 0; i < cache.getSize(); i++) {
      long id = cache.getIdForIndex(i);
      if (!cache.getAndClear(id)) continue;
      int lon = (int) (id >> 32), lat = (int) id;
      while (cache.readBoolean()) { // turn restrictions, which are for cars
        cache.readShort();
        cache.readBoolean();
        for (int k = 0; k < 4; k++) cache.readInt();
      }
      cache.readShort(); // height
      int size = cache.readVarLengthUnsigned();
      if (size > 0) {
        nodes.evaluate(false, cache.readUnified(size, nodes));
        if (nodes.getInitialcost() >= 1000000) blocked.set(node(lon, lat));
      }
      while (cache.hasMoreData()) {
        int end = cache.getEndPointer();
        int lon2 = lon + cache.readVarLengthSigned(), lat2 = lat + cache.readVarLengthSigned();
        int code = cache.readVarLengthUnsigned();
        byte[] description = code >> 1 > 0 ? cache.readUnified(code >> 1, way) : null;
        byte[] rest = cache.readDataUntil(end);
        if ((code & 1) != 0 || description == null || (lon == lon2 && lat == lat2)) continue;
        int k = kindOf(way, description);
        if (k < 0) continue;
        int a = node(lon, lat), b = node(lon2, lat2);
        int n = 0;
        xs[n] = nodeX.a[a];
        ys[n++] = nodeY.a[a];
        if (rest != null) {
          btools.util.ByteDataReader r = new btools.util.ByteDataReader(rest);
          int x = lon, y = lat;
          while (r.hasMoreData()) {
            x += r.readVarLengthSigned();
            y += r.readVarLengthSigned();
            r.readVarLengthSigned(); // height
            xs[n] = Math.round((x - 180000000) / 10f);
            ys[n++] = Math.round((y - 90000000) / 10f);
          }
        }
        xs[n] = nodeX.a[b];
        ys[n++] = nodeY.a[b];
        from.add(a);
        to.add(b);
        kind.add(k);
        for (int p = 1; p < n - 1; p++) {
          shape.add(xs[p]);
          shape.add(ys[p]);
        }
        shapeEnd.add(shape.n);
      }
    }
  }

  // --- The network

  static double metres(int x1, int y1, int x2, int y2) {
    double dx = (x2 - x1) * Math.cos(Math.toRadians((y1 + y2) / 2e5)) * 1.1132, dy = (y2 - y1) * 1.1132;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Leaves out points that hardly matter (Douglas-Peucker). */
  static int simplify(int[] x, int[] y, int n) {
    if (n < 3) return n;
    boolean[] keep = new boolean[n];
    keep[0] = keep[n - 1] = true;
    ArrayDeque<int[]> open = new ArrayDeque<>();
    open.push(new int[] {0, n - 1});
    double kx = Math.cos(Math.toRadians(y[0] / 1e5)) * 1.1132, ky = 1.1132;
    while (!open.isEmpty()) {
      int[] part = open.pop();
      double ax = x[part[0]] * kx, ay = y[part[0]] * ky, dx = x[part[1]] * kx - ax, dy = y[part[1]] * ky - ay;
      double length = dx * dx + dy * dy, worst = TOLERANCE * TOLERANCE;
      int at = -1;
      for (int i = part[0] + 1; i < part[1]; i++) {
        double px = x[i] * kx - ax, py = y[i] * ky - ay;
        double t = length == 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length));
        double d = Math.pow(px - t * dx, 2) + Math.pow(py - t * dy, 2);
        if (d > worst) {
          worst = d;
          at = i;
        }
      }
      if (at < 0) continue;
      keep[at] = true;
      open.push(new int[] {part[0], at});
      open.push(new int[] {at, part[1]});
    }
    int m = 0;
    for (int i = 0; i < n; i++) {
      if (!keep[i]) continue;
      x[m] = x[i];
      y[m++] = y[i];
    }
    return m;
  }

  static int[] parent;

  static int root(int i) {
    while (parent[i] != i) i = parent[i] = parent[parent[i]];
    return i;
  }

  /** The shape of an edge with both ends, forwards or backwards, added at position n. Returns the new number of points. */
  static int points(int e, boolean back, int[][] xy, int n) {
    int start = e == 0 ? 0 : shapeEnd.a[e - 1], count = (shapeEnd.a[e] - start) / 2;
    if (n + count + 2 > xy[0].length) {
      xy[0] = Arrays.copyOf(xy[0], (n + count + 2) * 2);
      xy[1] = Arrays.copyOf(xy[1], (n + count + 2) * 2);
    }
    int first = back ? to.a[e] : from.a[e], last = back ? from.a[e] : to.a[e];
    if (n == 0) {
      xy[0][0] = nodeX.a[first];
      xy[1][0] = nodeY.a[first];
      n = 1;
    }
    for (int i = 0; i < count; i++) {
      int at = start + 2 * (back ? count - 1 - i : i);
      xy[0][n] = shape.a[at];
      xy[1][n++] = shape.a[at + 1];
    }
    xy[0][n] = nodeX.a[last];
    xy[1][n++] = nodeY.a[last];
    return n;
  }

  record Edge(int a, int b, int kind, int[] x, int[] y) {}

  /** The kind of an edge for someone who leaves the node there. */
  static int kindFrom(int e, int node) {
    return from.a[e] == node ? kind.a[e] : reverse.a[kind.a[e]];
  }

  static int tileX(int x) {
    return (int) Math.floor((x / 1e5 + 180) / 360 * (1 << ZOOM));
  }

  static int tileY(int y) {
    double r = Math.toRadians(y / 1e5);
    return (int) Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << ZOOM));
  }

  static class Out extends ByteArrayOutputStream {
    void number(int v) {
      while ((v & ~127) != 0) {
        write(v & 127 | 128);
        v >>>= 7;
      }
      write(v);
    }
    void signed(int v) {
      number(v << 1 ^ v >> 31);
    }
    void text(String s) {
      byte[] b = s.getBytes(StandardCharsets.UTF_8);
      number(b.length);
      writeBytes(b);
    }
  }

  /** Writes one tile. Each node comes with the edges that were not written yet, and new nodes come with the edge that leads there. */
  static byte[] tile(List<Edge> edges, String[] names, int[] piece) {
    edges.sort(Comparator.comparingInt((Edge e) -> piece[e.a]).thenComparingInt(e -> e.y[0]).thenComparingInt(e -> e.x[0]));
    Map<Integer, Integer> used = new HashMap<>();
    for (Edge e : edges) {
      used.merge(e.kind, 1, Integer::sum);
      used.merge(reverse.a[e.kind], 1, Integer::sum);
    }
    List<Integer> order = new ArrayList<>(used.keySet());
    order.sort((p, q) -> used.get(q).equals(used.get(p)) ? names[p].compareTo(names[q]) : used.get(q) - used.get(p));
    Map<Integer, Integer> number = new HashMap<>();
    Out out = new Out();
    out.number(ride ? 2 : 1); // version of the format
    out.number(order.size());
    for (int k : order) {
      number.put(k, number.size());
      int space = names[k].indexOf(' ');
      for (String cost : names[k].substring(1, space).split("/")) out.number(Integer.parseInt(cost));
      out.text(names[k].substring(space + 1));
    }

    Map<Integer, List<Edge>> at = new HashMap<>();
    for (Edge e : edges) {
      at.computeIfAbsent(e.a, n -> new ArrayList<>()).add(e);
      if (e.b != e.a) at.computeIfAbsent(e.b, n -> new ArrayList<>()).add(e);
    }
    Set<Edge> written = Collections.newSetFromMap(new IdentityHashMap<>());
    Map<Integer, Integer> numbers = new HashMap<>();
    List<Integer> nodes = new ArrayList<>();
    out.number(at.size());
    out.number(edges.size());
    int lastX = 0, lastY = 0;
    for (Edge start : edges) {
      if (numbers.containsKey(start.a)) continue;
      out.signed(start.x[0] - lastX);
      out.signed(start.y[0] - lastY);
      out.number(piece[start.a]);
      lastX = start.x[0];
      lastY = start.y[0];
      int i = nodes.size();
      numbers.put(start.a, i);
      nodes.add(start.a);
      for (; i < nodes.size(); i++) {
        int n = nodes.get(i);
        List<Edge> open = new ArrayList<>();
        for (Edge e : at.get(n)) if (!written.contains(e)) open.add(e);
        out.number(open.size());
        for (Edge e : open) {
          written.add(e);
          boolean back = e.a != n;
          int target = back ? e.a : e.b;
          Integer seen = numbers.get(target);
          out.number(seen == null ? 0 : seen + 1 > i ? 2 * (seen - i) + 1 : 2 * (i - seen));
          if (seen == null) {
            numbers.put(target, nodes.size());
            nodes.add(target);
          }
          out.number(number.get(back ? reverse.a[e.kind] : e.kind));
          int count = e.x.length;
          out.number(count - 2);
          for (int p = 1; p < (seen == null ? count : count - 1); p++) {
            int q = back ? count - 1 - p : p, before = back ? q + 1 : q - 1;
            out.signed(e.x[q] - e.x[before]);
            out.signed(e.y[q] - e.y[before]);
          }
        }
      }
    }
    Deflater deflater = new Deflater(9, true);
    deflater.setInput(out.toByteArray());
    deflater.finish();
    ByteArrayOutputStream packed = new ByteArrayOutputStream();
    byte[] buffer = new byte[1 << 16];
    while (!deflater.finished()) packed.write(buffer, 0, deflater.deflate(buffer));
    deflater.end();
    return packed.toByteArray();
  }

  public static void main(String[] args) throws Exception {
    File[] files = new File(args[0]).listFiles((d, n) -> n.endsWith(".rd5"));
    Path output = Path.of(args[2]);
    Arrays.sort(files);
    ride = args.length > 3 && args[3].equals("ride");
    BExpressionMetaData meta = new BExpressionMetaData();
    BExpressionContextWay way = new BExpressionContextWay(4096, meta);
    BExpressionContextNode nodes = new BExpressionContextNode(4096, meta);
    nodes.setForeignContext(way);
    meta.readMetaData(new File(args[1], "lookups.dat"));
    // Has to be the same as in src/lib/brouter.ts.
    File profile = new File(args[1], ride ? "trekking.brf" : "hiking-mountain.brf");
    Map<String, String> settings = new HashMap<>(ride ? Map.of() : Map.of("path_preference", "3"));
    way.parseFile(profile, "global", settings);
    nodes.parseFile(profile, "global", settings);
    way.setAllTagsUsed();
    for (File f : files) {
      read(f, way, nodes);
      say(f.getName() + ": " + nodeX.n + " nodes, " + from.n + " edges, " + kinds.size() + " kinds so far");
    }

    // Two nodes on the same spot would become one, so one of them moves by a metre.
    int moved = 0;
    {
      long[] spots = new long[nodeX.n];
      for (int i = 0; i < nodeX.n; i++) spots[i] = (long) nodeX.a[i] << 32 | nodeY.a[i] & 0xffffffffL;
      long[] sorted = spots.clone();
      Arrays.parallelSort(sorted);
      Set<Long> twice = new HashSet<>(), all = new HashSet<>();
      for (int i = 1; i < sorted.length; i++) if (sorted[i] == sorted[i - 1]) twice.add(sorted[i]);
      for (int i = 0; i < spots.length; i++) {
        if (!twice.contains(spots[i]) || all.add(spots[i])) continue;
        long spot = spots[i];
        while (Arrays.binarySearch(sorted, spot) >= 0 || !all.add(spot)) spot += 1L << 32;
        nodeX.a[i] = (int) (spot >> 32);
        moved++;
      }
    }

    String[] names = kinds.keySet().toArray(String[]::new);
    int edges = from.n, count = nodeX.n;
    parent = IntStream.range(0, count).toArray();
    boolean[] use = new boolean[edges];
    double[] length = new double[edges];
    int[][] xy = {new int[1000], new int[1000]};
    for (int e = 0; e < edges; e++) {
      int a = from.a[e], b = to.a[e];
      // A closed gate, unless a marked hiking trail leads through it.
      if (names[kind.a[e]].charAt(0) == '-' && (blocked.get(a) || blocked.get(b))) continue;
      use[e] = true;
      int n = points(e, false, xy, 0);
      for (int p = 1; p < n; p++) length[e] += metres(xy[0][p - 1], xy[1][p - 1], xy[0][p], xy[1][p]);
      parent[root(a)] = root(b);
    }
    // The network is one large piece and some islands, which get numbers.
    double[] total = new double[count];
    for (int e = 0; e < edges; e++) if (use[e]) total[root(from.a[e])] += length[e];
    int[] order = IntStream.range(0, count).filter(i -> total[i] >= PIECE).boxed().sorted((p, q) -> Double.compare(total[q], total[p])).mapToInt(i -> i).toArray();
    int[] numberOf = new int[count];
    Arrays.fill(numberOf, -1);
    for (int i = 0; i < order.length; i++) numberOf[order[i]] = i;
    int[] piece = new int[count], degree = new int[count + 1];
    for (int i = 0; i < count; i++) piece[i] = numberOf[root(i)];
    for (int e = 0; e < edges; e++) {
      use[e] &= piece[from.a[e]] >= 0;
      if (!use[e]) continue;
      degree[from.a[e]]++;
      degree[to.a[e]]++;
    }
    say(moved + " nodes moved, " + order.length + " pieces, the largest with " + Math.round(total[order[0]] / 1000) + " km, the next with "
      + (order.length > 1 ? Math.round(total[order[1]] / 1000) : 0) + " km");

    int[] first = new int[count + 1];
    for (int i = 0; i < count; i++) first[i + 1] = first[i] + degree[i];
    int[] at = Arrays.copyOf(first, count), links = new int[first[count]];
    for (int e = 0; e < edges; e++) {
      if (!use[e]) continue;
      links[at[from.a[e]]++] = e;
      links[at[to.a[e]]++] = e;
    }
    // Nodes in the middle of a way are not needed.
    BitSet middle = new BitSet();
    for (int i = 0; i < count; i++) {
      if (degree[i] != 2 || links[first[i]] == links[first[i] + 1]) continue;
      // Both go on in the same way: what leads here is like what leads away.
      int in = reverse.a[kindFrom(links[first[i]], i)], out = kindFrom(links[first[i] + 1], i);
      if (names[in].substring(1).equals(names[out].substring(1))) middle.set(i);
    }
    Map<Long, List<Edge>> tiles = new HashMap<>();
    long made = 0, pointsLeft = 0;
    double kept = 0;
    for (int i = 0; i < count; i++) {
      if (middle.get(i)) continue;
      for (int l = first[i]; l < first[i + 1]; l++) {
        int e = links[l], n = 0, node = i;
        if (!use[e]) continue;
        while (true) {
          use[e] = false;
          kept += length[e];
          boolean back = from.a[e] != node;
          n = points(e, back, xy, n);
          node = back ? from.a[e] : to.a[e];
          if (!middle.get(node)) break;
          e = links[first[node]] == e ? links[first[node] + 1] : links[first[node]];
        }
        n = simplify(xy[0], xy[1], n);
        Edge edge = new Edge(i, node, kindFrom(links[l], i), Arrays.copyOf(xy[0], n), Arrays.copyOf(xy[1], n));
        made++;
        pointsLeft += n - 2;
        // In every tile that one of its points is in, so that a tap next to it finds it.
        Set<Long> in = new HashSet<>();
        for (int p = 0; p < n; p++) in.add((long) tileX(edge.x[p]) << 32 | tileY(edge.y[p]));
        for (long t : in) tiles.computeIfAbsent(t, k -> new ArrayList<>()).add(edge);
      }
    }
    // Squares without any way are written too, because a missing one means that nobody knows.
    for (List<Integer> c : covered) {
      for (int x = tileX(c.get(0) * 100000); x <= tileX((c.get(0) + 5) * 100000); x++) {
        for (int y = tileY((c.get(1) + 5) * 100000); y <= tileY(c.get(1) * 100000); y++) tiles.computeIfAbsent((long) x << 32 | y, k -> new ArrayList<>());
      }
    }
    tiles.keySet().removeIf(t -> !isWhole((int) (t >> 32), t.intValue()));
    say(made + " edges with " + pointsLeft + " points between, " + Math.round(kept / 1000) + " km, " + tiles.size() + " tiles");

    long[] sizes = tiles.entrySet().parallelStream().mapToLong(t -> {
      try {
        byte[] bytes = tile(t.getValue(), names, piece);
        Path file = output.resolve(ZOOM + "/" + (t.getKey() >> 32) + "/" + t.getKey().intValue() + ".bin");
        Files.createDirectories(file.getParent());
        Files.write(file, bytes);
        return bytes.length;
      } catch (Exception e) {
        throw new RuntimeException(e);
      }
    }).sorted().toArray();
    say(Math.round(Arrays.stream(sizes).sum() / 1e6) + " MB, half of the tiles are smaller than " + sizes[sizes.length / 2] / 1000 + " KB, the largest is " + sizes[sizes.length - 1] / 1000 + " KB");
  }
}
