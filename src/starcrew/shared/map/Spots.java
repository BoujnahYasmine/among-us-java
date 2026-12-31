package starcrew.shared.map;


/** Finds free standing points on the tile grid. */
public final class Spots {
    private final TiledMap map;

    public Spots(TiledMap map) {
        this.map = map;
    }

    /** A free standing point next to an object (used when a map has no spawn points). */
    public double[] accessPoint(MapObject o) {
        int x0 = (int) (o.x() / map.tileW) - 3, x1 = (int) ((o.x() + o.w()) / map.tileW) + 3;
        int y0 = (int) (o.y() / map.tileH) - 3, y1 = (int) ((o.y() + o.h()) / map.tileH) + 3;
        double best = Double.MAX_VALUE;
        double[] out = {o.cx(), o.cy()};
        for (int cy = y0; cy <= y1; cy++) {
            for (int cx = x0; cx <= x1; cx++) {
                if (map.isPathBlocked(cx, cy)) continue;
                double px = (cx + 0.5) * map.tileW, py = (cy + 0.5) * map.tileH;
                double d = o.distanceTo(px, py) * 4 + Math.hypot(px - o.cx(), py - o.cy());
                if (d < best) {
                    best = d;
                    out = new double[]{px, py};
                }
            }
        }
        return out;
    }
}
