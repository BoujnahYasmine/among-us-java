package starcrew.tools;

import starcrew.shared.map.TilePainter;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.List;

/**
 * Generates the original ship map "Starlight Station" (assets/maps/station.tmx, 80x50 tiles) and its tileset.
 * The output is a normal Tiled map you can keep editing in Tiled.
 *
 * <p>Run: {@code java -cp out starcrew.tools.MapGenerator [assets/maps]}
 */
public final class MapGenerator {
    static final int T = 24, W = 80, H = 50;

    static final String[] TYPES = {"space0", "floor", "corridor", "wall", "wall_top", "floor_blue",
            "floor_wood", "floor_red", "floor_green", "hazard", "space1"};
    static final int SPACE = 0, FLOOR = 1, CORRIDOR = 2, WALL = 3, WALL_TOP = 4, BLUE = 5, WOOD = 6, RED = 7,
            GREEN = 8, HAZARD = 9, SPACE_STARS = 10;

    record Room(String name, int x, int y, int w, int h, int floor) {
    }

    record Obj(String name, String type, int x, int y, int w, int h, Map<String, String> props) {
    }

    static final List<Room> ROOMS = List.of(
            new Room("Hydroponics", 3, 3, 14, 10, GREEN),
            new Room("Research Lab", 23, 3, 14, 9, BLUE),
            new Room("Observatory", 44, 2, 14, 10, FLOOR),
            new Room("Bridge", 64, 4, 13, 11, BLUE),
            new Room("Thruster Bay", 3, 19, 12, 12, RED),
            new Room("Command Deck", 25, 18, 18, 13, BLUE),
            new Room("Infirmary", 49, 19, 12, 10, GREEN),
            new Room("Crew Quarters", 66, 20, 11, 11, WOOD),
            new Room("Power Core", 3, 37, 13, 10, RED),
            new Room("Cargo Hold", 21, 37, 16, 10, WOOD),
            new Room("Workshop", 43, 37, 13, 10, FLOOR),
            new Room("Comms Array", 62, 36, 15, 11, GREEN));

    /** Corridors (x, y, w, h in tiles), 3 tiles wide. */
    static final int[][] CORRIDORS = {
            {17, 6, 6, 3}, {37, 5, 7, 3}, {58, 7, 6, 3},           // top row
            {15, 23, 10, 3}, {43, 22, 6, 3}, {61, 23, 5, 3},       // middle row
            {16, 40, 5, 3}, {37, 41, 6, 3}, {56, 40, 6, 3},        // bottom row
            {7, 13, 3, 6}, {30, 12, 3, 6}, {52, 12, 3, 7}, {70, 15, 3, 5},   // top -> middle
            {8, 31, 3, 6}, {30, 31, 3, 6}, {51, 29, 3, 8}, {70, 31, 3, 5}};  // middle -> bottom

    public static void main(String[] args) throws IOException {
        Path out = Path.of(args.length > 0 ? args[0] : "assets/maps");
        Files.createDirectories(out);
        writeTileset(out.resolve("station_tiles.png"));
        Files.writeString(out.resolve("station.tmx"), buildMap());
        System.out.println("Wrote " + out.resolve("station.tmx").toAbsolutePath());
    }

    static void writeTileset(Path file) throws IOException {
        BufferedImage img = new BufferedImage(TYPES.length * T, T, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        for (int i = 0; i < TYPES.length; i++) TilePainter.paint(g, TYPES[i], i * T, 0, T, i == SPACE_STARS ? 3 : 0);
        g.dispose();
        ImageIO.write(img, "png", file.toFile());
    }

    // ------------------------------------------------------------------ objects

    private final List<Obj> inter = new ArrayList<>();
    private final List<Obj> solid = new ArrayList<>();

    /** A task step: interaction zone = station + 1 tile around it; the station itself is solid. */
    void task(String task, int step, String label, String kind, String game, double delay, String room, String station,
              int x, int y, int w, int h) {
        Map<String, String> p = new TreeMap<>();
        p.put("task", task);
        p.put("step", String.valueOf(step));
        p.put("kind", kind);
        p.put("game", game);
        if (delay > 0) p.put("delay", String.valueOf((int) delay));
        p.put("room", room);
        p.put("station", station);
        inter.add(new Obj(label, "task", x - 1, y - 1, w + 2, h + 2, p));
        if (solid.stream().noneMatch(o -> o.x == x && o.y == y && o.name.equals(station))) {
            solid.add(new Obj(station, "solid", x, y, w, h, Map.of("room", room)));
        }
    }

    void sabotage(String type, String label, String room, String station, int x, int y, int w, int h) {
        inter.add(new Obj(label, "sabotage", x - 1, y - 1, w + 2, h + 2, Map.of("sabotage", type, "room", room, "station", station)));
        if (solid.stream().noneMatch(o -> o.x == x && o.y == y && o.name.equals(station))) {
            solid.add(new Obj(station, "solid", x, y, w, h, Map.of("room", room)));
        }
    }

    void furniture(String name, String room, int x, int y, int w, int h) {
        solid.add(new Obj(name, "solid", x, y, w, h, Map.of("room", room)));
    }

    void buildObjects() {
        // Hydroponics
        task("Water Seedlings", 1, "Water Seedlings", "short", "HOLD", 0, "Hydroponics", "st_water_plant", 5, 3, 1, 1);
        task("Clean Air Filter", 1, "Clean Air Filter", "short", "TARGETS", 0, "Hydroponics", "st_filter", 13, 3, 1, 1);
        sabotage("breach", "Seal Hydroponics Valve", "Hydroponics", "st_filter", 13, 3, 1, 1);
        furniture("plant", "Hydroponics", 10, 10, 1, 1);
        furniture("plant", "Hydroponics", 11, 10, 1, 1);
        // Research Lab
        task("Analyze Sample", 1, "Start Analyzer", "long", "START", 0, "Research Lab", "st_microscope", 25, 3, 1, 1);
        task("Analyze Sample", 2, "Check Results", "long", "SORT", 45, "Research Lab", "st_microscope", 25, 3, 1, 1);
        task("Sync Data", 1, "Download Data", "long", "PROGRESS", 0, "Research Lab", "st_download", 28, 3, 1, 1);
        furniture("table", "Research Lab", 33, 9, 2, 2);
        // Observatory
        task("Clear Debris", 1, "Clear Debris", "long", "TARGETS", 0, "Observatory", "st_target", 47, 2, 2, 1);
        task("Calibrate Telescope", 1, "Calibrate Telescope", "short", "ALIGN", 0, "Observatory", "st_lever", 55, 2, 1, 1);
        // Bridge
        task("Plot Course", 1, "Plot Course", "short", "SORT", 0, "Bridge", "st_wheel", 74, 5, 2, 2);
        task("Steady Helm", 1, "Steady Helm", "short", "TIMING", 0, "Bridge", "st_joystick", 66, 4, 1, 1);
        task("Sync Data", 2, "Upload Data", "long", "PROGRESS", 0, "Bridge", "st_upload", 68, 4, 1, 1);
        furniture("table", "Bridge", 73, 11, 2, 2);
        // Thruster Bay
        task("Refuel Thrusters", 2, "Fuel Thrusters", "long", "HOLD", 0, "Thruster Bay", "st_fuel_tank", 4, 20, 1, 2);
        task("Tune Thrusters", 1, "Tune Thrusters", "short", "TIMING", 0, "Thruster Bay", "st_distributor", 12, 19, 1, 1);
        furniture("barrel", "Thruster Bay", 4, 28, 1, 1);
        furniture("barrel", "Thruster Bay", 5, 28, 1, 1);
        // Command Deck (hub)
        task("Verify ID", 1, "Verify ID", "common", "CODE", 0, "Command Deck", "st_card_reader", 40, 18, 1, 1);
        task("Review Cameras", 1, "Review Cameras", "short", "PAIRS", 0, "Command Deck", "st_cams", 27, 18, 2, 1);
        furniture("table", "Command Deck", 26, 28, 2, 1);
        furniture("table", "Command Deck", 39, 28, 2, 1);
        // Infirmary
        task("Body Scan", 1, "Body Scan", "long", "SCAN", 0, "Infirmary", "scanner", 57, 26, 2, 2);
        furniture("bed", "Infirmary", 50, 19, 1, 2);
        furniture("bed", "Infirmary", 57, 19, 1, 2);
        // Crew Quarters
        task("Empty Trash", 1, "Empty Trash", "short", "HOLD", 0, "Crew Quarters", "st_trash", 67, 20, 1, 1);
        furniture("bed", "Crew Quarters", 75, 22, 1, 2);
        furniture("bed", "Crew Quarters", 75, 26, 1, 2);
        // Power Core
        task("Divert Power", 1, "Divert Power", "short", "ALIGN", 0, "Power Core", "st_power", 4, 37, 1, 1);
        task("Enter Launch Code", 1, "Enter Launch Code", "short", "CODE", 0, "Power Core", "st_keypad", 12, 37, 1, 1);
        task("Balance Cells", 1, "Balance Cells", "short", "SORT", 0, "Power Core", "st_manifold", 4, 45, 2, 1);
        sabotage("core", "Core Stabilizer A", "Power Core", "st_keypad", 12, 37, 1, 1);
        sabotage("core", "Core Stabilizer B", "Power Core", "st_manifold", 4, 45, 2, 1);
        sabotage("lights", "Fix Lights", "Power Core", "st_fuse_box", 13, 45, 1, 1);
        // Cargo Hold
        task("Refuel Thrusters", 1, "Pick Up Fuel", "long", "HOLD", 0, "Cargo Hold", "st_gas_can", 23, 37, 1, 1);
        task("Empty Chute", 1, "Empty Chute", "short", "HOLD", 0, "Cargo Hold", "st_chute", 33, 44, 2, 2);
        sabotage("breach", "Seal Cargo Valve", "Cargo Hold", "st_chute", 33, 44, 2, 2);
        furniture("big_crate", "Cargo Hold", 26, 40, 2, 2);
        furniture("crate", "Cargo Hold", 28, 45, 1, 1);
        furniture("crate", "Cargo Hold", 24, 44, 1, 1);
        // Workshop
        task("Repair Wiring", 1, "Repair Wiring", "common", "PLUGS", 0, "Workshop", "st_wires", 45, 37, 1, 1);
        task("Charge Shields", 1, "Charge Shields", "short", "TIMING", 0, "Workshop", "st_shields", 47, 45, 2, 1);
        furniture("barrel", "Workshop", 54, 45, 1, 1);
        // Comms Array
        task("Backup Logs", 1, "Backup Logs", "short", "PROGRESS", 0, "Comms Array", "st_download", 64, 36, 1, 1);
        sabotage("comms", "Fix Comms", "Comms Array", "st_radio", 75, 45, 1, 1);
        furniture("table", "Comms Array", 73, 40, 2, 1);

        String[][] vents = {
                {"vent A", "15", "11"}, {"vent A", "13", "29"}, {"vent A", "6", "44"},
                {"vent B", "24", "10"}, {"vent B", "41", "29"}, {"vent B", "35", "38"},
                {"vent C", "45", "10"}, {"vent C", "50", "27"}, {"vent C", "44", "46"},
                {"vent D", "65", "13"}, {"vent D", "67", "29"}, {"vent D", "63", "45"}};
        for (String[] v : vents) inter.add(new Obj(v[0], "vent", Integer.parseInt(v[1]), Integer.parseInt(v[2]), 1, 1, Map.of()));

        inter.add(new Obj("emergency button", "emergency", 33, 24, 1, 1, Map.of("room", "Command Deck")));
        solid.add(new Obj("emergency_table", "solid", 33, 24, 1, 1, Map.of("room", "Command Deck")));
        int[][] spawns = {{30, 24}, {36, 24}, {33, 21}, {33, 27}, {31, 22}, {35, 22}, {31, 26}, {35, 26}};
        for (int i = 0; i < spawns.length; i++) {
            inter.add(new Obj("spawn " + (i + 1), "spawn", spawns[i][0], spawns[i][1], 1, 1, Map.of()));
        }
    }

    // ------------------------------------------------------------------ tiles + xml

    String build() {
        int[] floor = new int[W * H];
        int[] room = new int[W * H];
        Arrays.fill(room, -1);
        for (int r = 0; r < ROOMS.size(); r++) {
            Room rm = ROOMS.get(r);
            for (int y = rm.y; y < rm.y + rm.h; y++)
                for (int x = rm.x; x < rm.x + rm.w; x++) {
                    floor[y * W + x] = rm.floor + 1;
                    room[y * W + x] = r;
                }
        }
        for (int[] c : CORRIDORS)
            for (int y = c[1]; y < c[1] + c[3]; y++)
                for (int x = c[0]; x < c[0] + c[2]; x++) {
                    if (room[y * W + x] >= 0) continue;
                    boolean door = isRoom(room, x - 1, y) || isRoom(room, x + 1, y) || isRoom(room, x, y - 1) || isRoom(room, x, y + 1);
                    floor[y * W + x] = (door ? HAZARD : CORRIDOR) + 1;
                }
        int[] walls = new int[W * H];
        int[] space = new int[W * H];
        Random rnd = new Random(42);
        for (int y = 0; y < H; y++)
            for (int x = 0; x < W; x++) {
                int i = y * W + x;
                space[i] = (rnd.nextInt(5) == 0 ? SPACE_STARS : SPACE) + 1;
                if (floor[i] != 0) continue;
                boolean near = false;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                        if (isFloor(floor, x + dx, y + dy)) near = true;
                if (near) walls[i] = (isFloor(floor, x, y + 1) ? WALL_TOP : WALL) + 1;
            }

        List<Obj> rooms = new ArrayList<>();
        for (Room r : ROOMS) rooms.add(new Obj(r.name, "room", r.x, r.y, r.w, r.h, Map.of()));
        buildObjects();

        StringBuilder sb = new StringBuilder();
        sb.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        sb.append("<map version=\"1.10\" tiledversion=\"1.12.2\" orientation=\"orthogonal\" renderorder=\"right-down\" ")
                .append("width=\"").append(W).append("\" height=\"").append(H).append("\" tilewidth=\"").append(T)
                .append("\" tileheight=\"").append(T).append("\" infinite=\"0\" nextlayerid=\"7\" nextobjectid=\"1000\">\n");
        sb.append(" <properties>\n  <property name=\"drawStations\" type=\"bool\" value=\"true\"/>\n")
                .append("  <property name=\"title\" value=\"Starlight Station\"/>\n </properties>\n");
        sb.append(" <tileset firstgid=\"1\" name=\"station\" tilewidth=\"").append(T).append("\" tileheight=\"").append(T)
                .append("\" tilecount=\"").append(TYPES.length).append("\" columns=\"").append(TYPES.length).append("\">\n");
        sb.append("  <image source=\"station_tiles.png\" width=\"").append(TYPES.length * T).append("\" height=\"").append(T).append("\"/>\n");
        for (int i = 0; i < TYPES.length; i++) {
            boolean s = i == WALL || i == WALL_TOP;
            sb.append("  <tile id=\"").append(i).append("\"><properties><property name=\"type\" value=\"").append(TYPES[i])
                    .append("\"/><property name=\"solid\" type=\"bool\" value=\"").append(s).append("\"/></properties></tile>\n");
        }
        sb.append(" </tileset>\n");
        layer(sb, 1, "space", space);
        layer(sb, 2, "floor", floor);
        layer(sb, 3, "walls", walls);
        int[] id = {1};
        group(sb, 4, "rooms", rooms, id);
        group(sb, 5, "interactions", inter, id);
        group(sb, 6, "collisions", solid, id);
        sb.append("</map>\n");
        return sb.toString();
    }

    static String buildMap() {
        return new MapGenerator().build();
    }

    static boolean isRoom(int[] room, int x, int y) {
        return x >= 0 && y >= 0 && x < W && y < H && room[y * W + x] >= 0;
    }

    static boolean isFloor(int[] floor, int x, int y) {
        return x >= 0 && y >= 0 && x < W && y < H && floor[y * W + x] != 0;
    }

    static void layer(StringBuilder sb, int id, String name, int[] data) {
        sb.append(" <layer id=\"").append(id).append("\" name=\"").append(name).append("\" width=\"").append(W)
                .append("\" height=\"").append(H).append("\">\n  <data encoding=\"csv\">\n");
        for (int y = 0; y < H; y++) {
            for (int x = 0; x < W; x++) {
                sb.append(data[y * W + x]);
                if (x < W - 1 || y < H - 1) sb.append(',');
            }
            sb.append('\n');
        }
        sb.append("</data>\n </layer>\n");
    }

    static void group(StringBuilder sb, int id, String name, List<Obj> objs, int[] nextId) {
        sb.append(" <objectgroup id=\"").append(id).append("\" name=\"").append(name).append("\">\n");
        for (Obj o : objs) {
            sb.append("  <object id=\"").append(nextId[0]++).append("\" name=\"").append(o.name).append("\" type=\"").append(o.type)
                    .append("\" x=\"").append(o.x * T).append("\" y=\"").append(o.y * T)
                    .append("\" width=\"").append(o.w * T).append("\" height=\"").append(o.h * T).append('"');
            if (o.props.isEmpty()) {
                sb.append("/>\n");
                continue;
            }
            sb.append("><properties>");
            new TreeMap<>(o.props).forEach((k, v) -> sb.append("<property name=\"").append(k).append("\" value=\"").append(v).append("\"/>"));
            sb.append("</properties></object>\n");
        }
        sb.append(" </objectgroup>\n");
    }
}
