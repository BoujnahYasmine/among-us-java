package starcrew.shared;

import java.util.*;

/** A JSON object with null-safe typed getters. Network messages are JObjs with a "t" (type) field. */
public final class JObj {
    public final Map<String, Object> map;

    public JObj() {
        this.map = new LinkedHashMap<>();
    }

    public JObj(Map<String, Object> map) {
        this.map = map;
    }

    /** A message of the given type. */
    public static JObj msg(String type) {
        return new JObj().put("t", type);
    }

    /** Parses one line; throws IllegalArgumentException if it is not a JSON object. */
    @SuppressWarnings("unchecked")
    public static JObj parse(String line) {
        Object o = Json.parse(line);
        if (!(o instanceof Map)) throw new IllegalArgumentException("not an object");
        return new JObj((Map<String, Object>) o);
    }

    public JObj put(String key, Object value) {
        map.put(key, value);
        return this;
    }

    public boolean has(String key) {
        return map.get(key) != null;
    }

    public String type() {
        return str("t", "");
    }

    public String str(String key, String def) {
        Object v = map.get(key);
        return v == null ? def : v.toString();
    }

    public double num(String key, double def) {
        Object v = map.get(key);
        if (v instanceof Number n) return n.doubleValue();
        if (v instanceof String s) {
            try {
                return Double.parseDouble(s);
            } catch (NumberFormatException ignored) {
            }
        }
        return def;
    }

    public int i(String key, int def) {
        double d = num(key, def);
        return Double.isFinite(d) ? (int) d : def;
    }

    public boolean bool(String key, boolean def) {
        Object v = map.get(key);
        return v instanceof Boolean b ? b : def;
    }

    @SuppressWarnings("unchecked")
    public JObj obj(String key) {
        Object v = map.get(key);
        return v instanceof Map ? new JObj((Map<String, Object>) v) : null;
    }

    @SuppressWarnings("unchecked")
    public List<Object> list(String key) {
        Object v = map.get(key);
        return v instanceof List ? (List<Object>) v : List.of();
    }

    @SuppressWarnings("unchecked")
    public List<JObj> objs(String key) {
        List<JObj> out = new ArrayList<>();
        for (Object o : list(key)) if (o instanceof Map) out.add(new JObj((Map<String, Object>) o));
        return out;
    }

    public List<Integer> ints(String key) {
        List<Integer> out = new ArrayList<>();
        for (Object o : list(key)) if (o instanceof Number n) out.add(n.intValue());
        return out;
    }

    @Override
    public String toString() {
        return Json.write(map);
    }
}
