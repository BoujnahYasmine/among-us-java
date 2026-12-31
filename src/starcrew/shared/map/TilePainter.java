package starcrew.shared.map;

import java.awt.*;
import java.util.Random;

/**
 * Draws a tile procedurally from its "type" property. Used by the map generator to build the
 * tileset image, and by {@link TiledMap} when a map's tileset image is missing.
 */
public final class TilePainter {
    private TilePainter() {
    }

    static final Color OUTLINE = new Color(0x3e3868);

    public static void paint(Graphics2D g, String type, int x, int y, int s, long seed) {
        String t = type == null ? "" : type;
        if (t.endsWith("_v")) t = t.substring(0, t.length() - 2);
        Random r = new Random(seed * 31 + t.hashCode());
        int u = Math.max(1, s / 24); // detail size: 1 at 24 px tiles, bigger for HD rendering

        if (t.startsWith("space")) {
            fill(g, 0x15132b, x, y, s, s);
            int stars = r.nextInt(3);
            for (int i = 0; i < stars; i++) {
                g.setColor(r.nextBoolean() ? new Color(0xe9e6ff) : new Color(0x8c88c9));
                int sz = (r.nextInt(5) == 0 ? 2 : 1) * u;
                int sx = x + r.nextInt(s - 2 * u), sy = y + r.nextInt(s - 2 * u);
                if (u > 1) g.fillOval(sx, sy, sz, sz); else g.fillRect(sx, sy, sz, sz);
            }
            return;
        }
        switch (t) {
            case "floor" -> panel(g, x, y, s, u, 0xd8d5ea, 0xe6e3f4, 0xc2bedc);
            case "corridor", "corridor_light" -> {
                panel(g, x, y, s, u, 0xc5c1de, 0xd3d0e8, 0xaeaad0);
                fill(g, 0xb4b0d4, x + s / 2 - u, y + 4 * u, 2 * u, s - 8 * u);
            }
            case "wall" -> {
                fill(g, 0x3e3868, x, y, s, s);
                fill(g, 0x4f4880, x, y, s, 3 * u);
            }
            case "wall_top" -> {
                fill(g, 0xd9d6ef, x, y, s, s);
                fill(g, 0xb9b4da, x, y + s * 2 / 3, s, 2 * u);
                fill(g, 0x3e3868, x, y, s, 4 * u);
                fill(g, 0x9c97c6, x, y + s - 2 * u, s, 2 * u);
            }
            case "floor_blue" -> checker(g, x, y, s, 0x9fd0f5, 0x8cc3ee);
            case "floor_green" -> checker(g, x, y, s, 0xaee3a6, 0x9bd694);
            case "floor_wood" -> {
                fill(g, 0xe7b071, x, y, s, s);
                g.setColor(new Color(0xcc9152));
                for (int i = s / 4; i < s; i += s / 4) g.fillRect(x, y + i, s, u);
                g.fillRect(x + (int) (seed % 3 + 1) * s / 4, y, u, s / 4);
            }
            case "floor_red" -> {
                fill(g, 0xf19c88, x, y, s, s);
                g.setColor(new Color(0xdd8471));
                for (int i = 3 * u; i < s; i += 4 * u) g.fillRect(x, y + i, s, u);
            }
            case "hazard" -> {
                fill(g, 0x3e3868, x, y, s, s);
                g.setColor(new Color(0xf2c94c));
                Shape old = g.getClip();
                g.clipRect(x, y, s, s);
                for (int i = -s; i < s * 2; i += 8 * u) g.fillPolygon(new int[]{x + i, x + i + 4 * u, x + i + 4 * u + s, x + i + s},
                        new int[]{y, y, y + s, y + s}, 4);
                g.setClip(old);
            }
            case "shadow_top" -> gradient(g, x, y, s, true);
            case "shadow_left", "shadow_right" -> gradient(g, x, y, s, false);
            case "task" -> {
                g.setColor(new Color(242, 201, 76, 120));
                g.fillOval(x + 4, y + 4, s - 8, s - 8);
            }
            case "vent" -> vent(g, x, y, s);
            case "emergency" -> {
                fill(g, 0x8a86b6, x + 2, y + 6, s - 4, s - 8);
                g.setColor(new Color(0xe5484d));
                g.fillOval(x + 5, y + 3, s - 10, s - 10);
            }
            case "spawn", "" -> {
                // invisible markers / unknown empty
            }
            default -> {
                if (t.startsWith("rug_")) {
                    int c = t.contains("pink") ? 0xf7a8c4 : t.contains("blue") ? 0x8fa8f0 : 0xf2c94c;
                    fill(g, c, x, y, s, s);
                } else if (t.startsWith("wd_")) {
                    fill(g, 0x8a86b6, x + s / 4, y + s / 4, s / 2, s / 3);
                } else {
                    // furniture / station block
                    g.setColor(new Color(0x8a86b6));
                    g.fillRoundRect(x + 2, y + 2, s - 4, s - 4, 6, 6);
                    g.setColor(OUTLINE);
                    g.drawRoundRect(x + 2, y + 2, s - 5, s - 5, 6, 6);
                }
            }
        }
    }

    public static void vent(Graphics2D g, int x, int y, int s) {
        fill(g, 0x8a86b6, x + 1, y + 3, s - 2, s - 6);
        g.setColor(OUTLINE);
        g.drawRect(x + 1, y + 3, s - 3, s - 7);
        for (int i = y + 6; i < y + s - 5; i += 3) g.fillRect(x + 4, i, s - 8, 1);
    }

    private static void fill(Graphics2D g, int rgb, int x, int y, int w, int h) {
        g.setColor(new Color(rgb));
        g.fillRect(x, y, w, h);
    }

    private static void panel(Graphics2D g, int x, int y, int s, int u, int base, int light, int dark) {
        fill(g, base, x, y, s, s);
        fill(g, light, x, y, s, u);
        fill(g, light, x, y, u, s);
        fill(g, dark, x, y + s - u, s, u);
        fill(g, dark, x + s - u, y, u, s);
    }

    private static void checker(Graphics2D g, int x, int y, int s, int a, int b) {
        int h = s / 2;
        fill(g, a, x, y, s, s);
        fill(g, b, x + h, y, s - h, h);
        fill(g, b, x, y + h, h, s - h);
    }

    private static void gradient(Graphics2D g, int x, int y, int s, boolean vertical) {
        g.setPaint(vertical
                ? new GradientPaint(x, y, new Color(0, 0, 0, 70), x, y + s, new Color(0, 0, 0, 0))
                : new GradientPaint(x, y, new Color(0, 0, 0, 50), x + s, y, new Color(0, 0, 0, 0)));
        g.fillRect(x, y, s, s);
    }
}
