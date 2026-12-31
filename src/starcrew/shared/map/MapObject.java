package starcrew.shared.map;

import java.awt.geom.Point2D;
import java.awt.geom.Rectangle2D;
import java.util.Map;

/** An object from a Tiled object layer (room, task, vent, spawn, solid, ...). Coordinates are in pixels. */
public record MapObject(int id, String name, String type, double x, double y, double w, double h,
                        Map<String, String> props) {

    public String prop(String key) {
        return props.get(key);
    }

    public String prop(String key, String fallback) {
        return props.getOrDefault(key, fallback);
    }

    public double cx() {
        return x + w / 2;
    }

    public double cy() {
        return y + h / 2;
    }

    public Point2D center() {
        return new Point2D.Double(cx(), cy());
    }

    public Rectangle2D bounds() {
        return new Rectangle2D.Double(x, y, w, h);
    }

    public boolean contains(double px, double py) {
        return px >= x && py >= y && px < x + w && py < y + h;
    }

    /** Distance from a point to the closest edge of this object (0 when inside). */
    public double distanceTo(double px, double py) {
        double dx = Math.max(Math.max(x - px, 0), px - (x + w));
        double dy = Math.max(Math.max(y - py, 0), py - (y + h));
        return Math.hypot(dx, dy);
    }

    public boolean isType(String t) {
        return type != null && type.equalsIgnoreCase(t);
    }
}
