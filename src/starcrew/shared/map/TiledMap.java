package starcrew.shared.map;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import javax.imageio.ImageIO;
import javax.xml.parsers.DocumentBuilderFactory;
import java.awt.*;
import java.awt.geom.Rectangle2D;
import java.awt.image.BufferedImage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.List;

/**
 * Loads an orthogonal Tiled map (.tmx, CSV layers) and answers collision questions.
 *
 * <p>Conventions read from the map:
 * <ul>
 *   <li>tile property {@code type} (string) and {@code solid} (bool)</li>
 *   <li>a tile layer named {@code space} never counts as walkable ground</li>
 *   <li>objects of type {@code room, task, sabotage, vent, spawn, emergency, solid}</li>
 *   <li>map property {@code drawStations} (bool): draw station icons, vents and furniture over the tiles</li>
 *   <li>map property {@code background} (string): optional pre-rendered image drawn under the tiles</li>
 * </ul>
 */
public final class TiledMap {
    private static final int GID_MASK = 0x1FFFFFFF;

    public final int width, height, tileW, tileH;
    public final Path file;
    public final List<MapObject> objects = new ArrayList<>();
    private final Map<String, String> properties = new HashMap<>();
    private final List<Tileset> tilesets = new ArrayList<>();
    private final List<Layer> layers = new ArrayList<>();
    private final List<Rectangle2D> solidRects = new ArrayList<>();
    private boolean[] walkable;
    private boolean[] pathBlocked;
    private BufferedImage baked;
    private boolean missingTileImages;

    private record Tileset(int firstGid, int tileW, int tileH, int columns, int count, BufferedImage image,
                           Map<Integer, String> types, Set<Integer> solids) {
    }

    private record Layer(String name, int[] gids, boolean visible) {
    }

    private TiledMap(Path file, int width, int height, int tileW, int tileH) {
        this.file = file;
        this.width = width;
        this.height = height;
        this.tileW = tileW;
        this.tileH = tileH;
    }

    // ------------------------------------------------------------------ loading

    /** Loads and pre-renders the map (for clients). */
    public static TiledMap load(Path file) throws Exception {
        return load(file, true);
    }

    /** Loads the map; {@code render=false} skips drawing it (dedicated server). */
    public static TiledMap load(Path file, boolean render) throws Exception {
        Document doc = parse(file);
        Element root = doc.getDocumentElement();
        if (!"orthogonal".equals(root.getAttribute("orientation"))) {
            throw new IllegalArgumentException("Only orthogonal maps are supported: " + file);
        }
        TiledMap map = new TiledMap(file, intAttr(root, "width"), intAttr(root, "height"),
                intAttr(root, "tilewidth"), intAttr(root, "tileheight"));
        map.properties.putAll(readProperties(root));

        for (Element ts : children(root, "tileset")) map.tilesets.add(map.readTileset(ts, file.getParent()));
        map.tilesets.sort(Comparator.comparingInt(Tileset::firstGid));

        for (Element child : children(root, null)) {
            switch (child.getTagName()) {
                case "layer" -> map.layers.add(map.readLayer(child));
                case "objectgroup" -> map.readObjects(child);
                default -> {
                }
            }
        }
        map.buildCollision();
        if (render) map.bake();
        return map;
    }

    private Tileset readTileset(Element ts, Path dir) throws Exception {
        int firstGid = intAttr(ts, "firstgid");
        String source = ts.getAttribute("source");
        if (!source.isEmpty()) {             // external .tsx tileset
            Path tsx = dir.resolve(source);
            ts = parse(tsx).getDocumentElement();
            dir = tsx.getParent();
        }
        int tw = intAttr(ts, "tilewidth"), th = intAttr(ts, "tileheight");
        int columns = intAttr(ts, "columns"), count = intAttr(ts, "tilecount");
        BufferedImage image = null;
        List<Element> imgs = children(ts, "image");
        if (!imgs.isEmpty()) {
            Path p = dir.resolve(imgs.get(0).getAttribute("source"));
            if (Files.exists(p)) image = ImageIO.read(p.toFile());
        }
        if (image == null) missingTileImages = true;

        Map<Integer, String> types = new HashMap<>();
        Set<Integer> solids = new HashSet<>();
        for (Element tile : children(ts, "tile")) {
            int id = intAttr(tile, "id");
            Map<String, String> props = readProperties(tile);
            String type = props.getOrDefault("type", attrOrNull(tile, "type", "class"));
            if (type != null) types.put(id, type);
            if ("true".equalsIgnoreCase(props.get("solid"))) solids.add(id);
        }
        return new Tileset(firstGid, tw, th, Math.max(columns, 1), count, image, types, solids);
    }

    private Layer readLayer(Element el) {
        Element data = children(el, "data").get(0);
        String enc = data.getAttribute("encoding");
        if (!"csv".equals(enc)) {
            throw new IllegalArgumentException("Layer '" + el.getAttribute("name")
                    + "' must use CSV encoding (Tiled: Map > Map Properties > Tile Layer Format = CSV)");
        }
        int[] gids = new int[width * height];
        String[] parts = data.getTextContent().trim().split("\\s*,\\s*");
        for (int i = 0; i < Math.min(parts.length, gids.length); i++) {
            gids[i] = (int) (Long.parseLong(parts[i].trim()) & GID_MASK);
        }
        return new Layer(el.getAttribute("name"), gids, !"0".equals(el.getAttribute("visible")));
    }

    private void readObjects(Element group) {
        for (Element o : children(group, "object")) {
            String type = attrOrNull(o, "type", "class");
            objects.add(new MapObject(intAttr(o, "id"), o.getAttribute("name"), type == null ? "" : type,
                    dblAttr(o, "x"), dblAttr(o, "y"), dblAttr(o, "width"), dblAttr(o, "height"),
                    readProperties(o)));
        }
    }

    // ------------------------------------------------------------------ collision

    private void buildCollision() {
        for (MapObject o : objects) {
            if ((o.isType("solid") || o.isType("collision") || o.isType("wall")) && o.w() > 0 && o.h() > 0) {
                solidRects.add(o.bounds());
            }
        }
        walkable = new boolean[width * height];
        pathBlocked = new boolean[width * height];
        for (int i = 0; i < walkable.length; i++) {
            boolean ground = false, solid = false;
            for (Layer layer : layers) {
                int gid = layer.gids[i];
                if (gid == 0) continue;
                Tileset ts = tilesetFor(gid);
                if (ts == null) continue;
                int id = gid - ts.firstGid;
                if (ts.solids.contains(id)) solid = true;
                String type = ts.types.get(id);
                boolean spaceTile = layer.name.equalsIgnoreCase("space") || (type != null && type.startsWith("space"));
                if (!spaceTile && !"spawn".equals(type)) ground = true;
            }
            walkable[i] = ground && !solid;
        }
        for (int cy = 0; cy < height; cy++) {
            for (int cx = 0; cx < width; cx++) {
                int i = cy * width + cx;
                Rectangle2D cell = new Rectangle2D.Double(cx * tileW + 2, cy * tileH + 2, tileW - 4, tileH - 4);
                pathBlocked[i] = !walkable[i] || solidRects.stream().anyMatch(r -> r.intersects(cell));
            }
        }
    }

    private Tileset tilesetFor(int gid) {
        Tileset found = null;
        for (Tileset ts : tilesets) {
            if (ts.firstGid <= gid) found = ts;
            else break;
        }
        return found;
    }

    public boolean isWalkableCell(int cx, int cy) {
        return cx >= 0 && cy >= 0 && cx < width && cy < height && walkable[cy * width + cx];
    }

    /** True when a cell cannot be used by path-finding (wall, space or furniture). */
    public boolean isPathBlocked(int cx, int cy) {
        return cx < 0 || cy < 0 || cx >= width || cy >= height || pathBlocked[cy * width + cx];
    }

    /** True when the given hit box overlaps a wall, empty space or a solid object. */
    public boolean collides(Rectangle2D box) {
        int x0 = (int) Math.floor(box.getMinX() / tileW), x1 = (int) Math.floor((box.getMaxX() - 0.001) / tileW);
        int y0 = (int) Math.floor(box.getMinY() / tileH), y1 = (int) Math.floor((box.getMaxY() - 0.001) / tileH);
        for (int cy = y0; cy <= y1; cy++)
            for (int cx = x0; cx <= x1; cx++)
                if (!isWalkableCell(cx, cy)) return true;
        for (Rectangle2D r : solidRects) if (r.intersects(box)) return true;
        return false;
    }

    /** Cheap line-of-sight test: walls (non-walkable cells) block sight, furniture does not. */
    public boolean lineOfSight(double ax, double ay, double bx, double by) {
        double dist = Math.hypot(bx - ax, by - ay);
        int steps = Math.max(1, (int) (dist / 6));
        for (int i = 1; i < steps; i++) {
            double t = (double) i / steps;
            int cx = (int) ((ax + (bx - ax) * t) / tileW), cy = (int) ((ay + (by - ay) * t) / tileH);
            if (!isWalkableCell(cx, cy)) return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ rendering

    private void bake() throws Exception {
        baked = new BufferedImage(width * tileW, height * tileH, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = baked.createGraphics();
        String bg = properties.get("background");
        if (bg != null && Files.exists(file.getParent().resolve(bg))) {
            g.drawImage(ImageIO.read(file.getParent().resolve(bg).toFile()), 0, 0, null);
        } else {
            g.setColor(new Color(0x15132b));
            g.fillRect(0, 0, baked.getWidth(), baked.getHeight());
        }
        if (bg == null) {
            for (Layer layer : layers) {
                if (!layer.visible) continue;
                for (int i = 0; i < layer.gids.length; i++) {
                    int gid = layer.gids[i];
                    if (gid != 0) drawTile(g, gid, (i % width) * tileW, (i / width) * tileH, i);
                }
            }
        }
        g.dispose();
    }

    private void drawTile(Graphics2D g, int gid, int px, int py, long seed) {
        Tileset ts = tilesetFor(gid);
        if (ts == null) return;
        int id = gid - ts.firstGid;
        if (ts.image != null) {
            int sx = (id % ts.columns) * ts.tileW, sy = (id / ts.columns) * ts.tileH;
            if (sx + ts.tileW <= ts.image.getWidth() && sy + ts.tileH <= ts.image.getHeight()) {
                int dy = py + tileH - ts.tileH;  // Tiled aligns oversized tiles to the bottom-left
                g.drawImage(ts.image, px, dy, px + ts.tileW, dy + ts.tileH, sx, sy, sx + ts.tileW, sy + ts.tileH, null);
                return;
            }
        }
        TilePainter.paint(g, ts.types.get(id), px, py, tileW, seed);
    }

    public BufferedImage image() {
        return baked;
    }

    /**
     * The map painted at {@code k} times its size, smooth (anti-aliased), for high-resolution screens.
     * Procedural maps (drawStations) are repainted tile by tile at the bigger size; maps with tileset artwork
     * have their tiles scaled smoothly.
     */
    public BufferedImage renderScaled(int k) throws Exception {
        BufferedImage img = new BufferedImage(width * tileW * k, height * tileH * k, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        String bg = properties.get("background");
        if (bg != null && Files.exists(file.getParent().resolve(bg))) {
            g.drawImage(ImageIO.read(file.getParent().resolve(bg).toFile()), 0, 0, img.getWidth(), img.getHeight(), null);
            g.dispose();
            return img;
        }
        g.setColor(new Color(0x15132b));
        g.fillRect(0, 0, img.getWidth(), img.getHeight());
        boolean procedural = drawStations();
        for (Layer layer : layers) {
            if (!layer.visible) continue;
            for (int i = 0; i < layer.gids.length; i++) {
                int gid = layer.gids[i];
                if (gid == 0) continue;
                Tileset ts = tilesetFor(gid);
                if (ts == null) continue;
                int id = gid - ts.firstGid, px = (i % width) * tileW * k, py = (i / width) * tileH * k;
                if (!procedural && ts.image != null) {
                    int sx = (id % ts.columns) * ts.tileW, sy = (id / ts.columns) * ts.tileH;
                    if (sx + ts.tileW <= ts.image.getWidth() && sy + ts.tileH <= ts.image.getHeight()) {
                        int dy = py + (tileH - ts.tileH) * k;
                        g.drawImage(ts.image, px, dy, px + ts.tileW * k, dy + ts.tileH * k, sx, sy, sx + ts.tileW, sy + ts.tileH, null);
                        continue;
                    }
                }
                TilePainter.paint(g, ts.types.get(id), px, py, tileW * k, i);
            }
        }
        g.dispose();
        return img;
    }

    /** Whether the game should draw station icons, vents and furniture itself (on top of the tiles). */
    public boolean drawStations() {
        String v = properties.get("drawStations");
        return v != null ? Boolean.parseBoolean(v) : missingTileImages;
    }

    public String property(String key) {
        return properties.get(key);
    }

    public int pixelWidth() {
        return width * tileW;
    }

    public int pixelHeight() {
        return height * tileH;
    }

    public List<MapObject> objectsOfType(String type) {
        return objects.stream().filter(o -> o.isType(type)).toList();
    }

    // ------------------------------------------------------------------ XML helpers

    private static Document parse(Path p) throws Exception {
        DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
        f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        f.setExpandEntityReferences(false);
        return f.newDocumentBuilder().parse(p.toFile());
    }

    private static List<Element> children(Element parent, String tag) {
        List<Element> out = new ArrayList<>();
        NodeList nl = parent.getChildNodes();
        for (int i = 0; i < nl.getLength(); i++) {
            Node n = nl.item(i);
            if (n instanceof Element e && (tag == null || e.getTagName().equals(tag))) out.add(e);
        }
        return out;
    }

    private static Map<String, String> readProperties(Element el) {
        Map<String, String> out = new HashMap<>();
        for (Element props : children(el, "properties")) {
            for (Element p : children(props, "property")) {
                String v = p.hasAttribute("value") ? p.getAttribute("value") : p.getTextContent();
                out.put(p.getAttribute("name"), v);
            }
        }
        return out;
    }

    private static String attrOrNull(Element el, String... names) {
        for (String n : names) if (el.hasAttribute(n) && !el.getAttribute(n).isEmpty()) return el.getAttribute(n);
        return null;
    }

    private static int intAttr(Element el, String name) {
        String v = el.getAttribute(name);
        return v.isEmpty() ? 0 : (int) Double.parseDouble(v);
    }

    private static double dblAttr(Element el, String name) {
        String v = el.getAttribute(name);
        return v.isEmpty() ? 0 : Double.parseDouble(v);
    }
}
