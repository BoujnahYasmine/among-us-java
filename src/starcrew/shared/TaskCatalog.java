package starcrew.shared;

import starcrew.shared.map.MapObject;
import starcrew.shared.map.TiledMap;

import java.awt.geom.Rectangle2D;
import java.util.*;

/**
 * Tasks and sabotage stations read from the map's "interactions" objects.
 *
 * <p>Task object properties: {@code task} (task id/title, defaults to the object name), {@code step} (1, 2, ...),
 * {@code kind} (common / long / short), {@code game} ({@link MiniGame} name), {@code delay} (seconds that must pass
 * after the previous step), {@code room}, {@code station} (icon name).
 * Sabotage object properties: {@code sabotage} (lights / comms / core / breach), {@code room}, {@code station}.
 */
public final class TaskCatalog {
    public record Step(MapObject station, String label, MiniGame game, double delay) {
        public String room() {
            return station.prop("room", "");
        }
    }

    public record TaskDef(String id, String title, String kind, List<Step> steps) {
        public boolean isLong() {
            return "long".equals(kind);
        }
    }

    public final List<TaskDef> tasks = new ArrayList<>();
    public final Map<String, TaskDef> byId = new LinkedHashMap<>();
    public final Map<SabotageType, List<MapObject>> sabotageStations = new EnumMap<>(SabotageType.class);
    public final List<MapObject> vents, spawns, rooms, solids;
    public final MapObject emergency;

    public TaskCatalog(TiledMap map) {
        Map<String, List<MapObject>> groups = new LinkedHashMap<>();
        for (MapObject o : map.objectsOfType("task")) {
            groups.computeIfAbsent(o.prop("task", o.name()), k -> new ArrayList<>()).add(o);
        }
        for (var e : groups.entrySet()) {
            List<MapObject> objs = new ArrayList<>(e.getValue());
            objs.sort(Comparator.comparingInt(o -> parseInt(o.prop("step"), 1)));
            List<Step> steps = new ArrayList<>();
            String kind = "short";
            for (MapObject o : objs) {
                MiniGame def = defaultGame(o.prop("station", ""));
                steps.add(new Step(o, o.name(), MiniGame.parse(o.prop("game"), def), parseDouble(o.prop("delay"))));
                kind = o.prop("kind", objs.size() > 1 ? "long" : kind);
            }
            TaskDef d = new TaskDef(e.getKey(), e.getKey(), kind, steps);
            tasks.add(d);
            byId.put(d.id, d);
        }
        for (MapObject o : map.objectsOfType("sabotage")) {
            SabotageType t = SabotageType.parse(o.prop("sabotage", ""));
            if (t == null) {
                String n = (o.name() + o.prop("station", "")).toLowerCase();
                t = n.contains("light") || n.contains("fuse") ? SabotageType.LIGHTS : SabotageType.COMMS;
            }
            sabotageStations.computeIfAbsent(t, k -> new ArrayList<>()).add(o);
        }
        vents = map.objectsOfType("vent");
        spawns = map.objectsOfType("spawn");
        rooms = map.objectsOfType("room");
        solids = map.objectsOfType("solid");
        List<MapObject> em = map.objectsOfType("emergency");
        emergency = em.isEmpty() ? null : em.get(0);
    }

    public List<SabotageType> availableSabotages() {
        return new ArrayList<>(sabotageStations.keySet());
    }

    public List<MapObject> stations(SabotageType t) {
        return sabotageStations.getOrDefault(t, List.of());
    }

    public String roomAt(double x, double y) {
        for (MapObject r : rooms) if (r.contains(x, y)) return r.name();
        return "Hallway";
    }

    /** Index of an object in a list, used as a compact network id. */
    public static int indexOf(List<MapObject> list, MapObject o) {
        return o == null ? -1 : list.indexOf(o);
    }

    /** Is a player standing at (x, y) close enough to use this zone? */
    public static boolean inZone(MapObject zone, double x, double y) {
        return zone.distanceTo(x, y - 6) <= Constants.USE_RANGE;
    }

    /** Feet hit box of a player whose position (bottom-centre of the sprite frame) is (x, y). */
    public static Rectangle2D feet(double x, double y) {
        return new Rectangle2D.Double(x - Constants.FRAME / 2.0 + Constants.FEET_X, y - Constants.FRAME + Constants.FEET_Y,
                Constants.FEET_W, Constants.FEET_H);
    }

    /** Which panel a station uses when the map does not say. */
    public static MiniGame defaultGame(String station) {
        return switch (station) {
            case "st_fuel_tank", "st_gas_can", "st_trash", "st_chute" -> MiniGame.HOLD;
            case "st_download", "st_upload" -> MiniGame.PROGRESS;
            case "st_manifold", "st_wheel" -> MiniGame.SORT;
            case "st_cams" -> MiniGame.PAIRS;
            case "st_wires" -> MiniGame.PLUGS;
            case "st_lever", "st_power", "st_joystick" -> MiniGame.ALIGN;
            case "st_distributor", "st_shields" -> MiniGame.TIMING;
            case "st_target", "st_filter", "st_water_plant" -> MiniGame.TARGETS;
            case "st_keypad", "st_card_reader" -> MiniGame.CODE;
            case "scanner" -> MiniGame.SCAN;
            case "st_microscope" -> MiniGame.START;
            default -> MiniGame.HOLD;
        };
    }

    private static int parseInt(String s, int def) {
        try {
            return s == null ? def : Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return def;
        }
    }

    private static double parseDouble(String s) {
        try {
            return s == null ? 0 : Double.parseDouble(s.trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
