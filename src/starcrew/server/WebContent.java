package starcrew.server;

import starcrew.shared.JObj;
import starcrew.shared.SabotageType;
import starcrew.shared.TaskCatalog;
import starcrew.shared.TaskCatalog.Step;
import starcrew.shared.TaskCatalog.TaskDef;
import starcrew.shared.map.MapObject;
import starcrew.shared.map.TiledMap;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;

/**
 * Serves the browser game: static files from web/, images from assets/, the map as JSON + PNG, the station icons;
 * and upgrades /ws requests to WebSockets.
 */
public final class WebContent {
    /** Station names in the order they appear (row by row) in task_stations.png. */
    private static final String[] STATIONS = {
            "st_fuel_tank", "st_lever", "st_keypad", "st_manifold", "st_cams", "scanner",
            "st_microscope", "st_trash", "st_download", "st_target", "st_filter", "st_water_plant",
            "st_wheel", "st_joystick", "st_card_reader", "st_upload", "st_gas_can", "st_chute",
            "st_wires", "st_distributor", "st_power", "st_fuse_box", "st_radio", "st_shields"};
    private static final Set<String> ASSET_FILES = Set.of("players_sheet.png", "welcome_no_text.png",
            "welcome_background_only.png", "welcome_wallpaper.png", "title_logo.png", "press_enter.png");

    private final Path assets, web;
    private final byte[] mapJson, mapPng, mapHdPng;
    private volatile String roomCode = "";

    /** The room code, given only to browsers on the host computer itself (so the host never has to type it). */
    public void setRoomCode(String code) {
        this.roomCode = code;
    }
    private final Map<String, byte[]> icons = new HashMap<>();

    public WebContent(Path assets, Path web, TiledMap map) throws IOException {
        this.assets = assets;
        this.web = web;
        JObj json = buildMapJson(map);
        List<String> optional = new ArrayList<>();
        for (String f : ASSET_FILES) if (Files.exists(assets.resolve(f))) optional.add(f);
        json.put("assets", optional); // which optional pictures exist, so the page only asks for those
        JObj cos = new JObj();
        for (int i = 0; i < starcrew.shared.Cosmetics.SLOTS.length; i++) cos.put(starcrew.shared.Cosmetics.SLOTS[i], starcrew.shared.Cosmetics.NAMES.get(i));
        json.put("cosmetics", cos);
        List<String> pics = new ArrayList<>(); // optional artwork: assets/cosmetics/<slot>_<id>.png
        Path cosDir = assets.resolve("cosmetics");
        if (Files.isDirectory(cosDir)) try (var files = Files.list(cosDir)) {
            files.map(p -> p.getFileName().toString()).filter(n -> n.matches("[a-z]+_[0-9]+\\.png")).forEach(pics::add);
        }
        json.put("cosmeticPictures", pics);
        this.mapJson = json.toString().getBytes(StandardCharsets.UTF_8);
        this.mapPng = png(map.image());
        byte[] hd;
        try {
            hd = png(map.renderScaled(2)); // smooth, double-resolution map for the "Smooth" graphics mode
        } catch (Exception e) {
            hd = mapPng;
        }
        this.mapHdPng = hd;
        Path st = assets.resolve("task_stations.png");
        if (Files.exists(st)) cutIcons(ImageIO.read(st.toFile()));
    }

    // ================================================================== HTTP

    /** Handles one HTTP request. Returns a WebSocket if the request was an upgrade to /ws, else null. */
    WebSocket handle(Socket s) throws IOException {
        s.setSoTimeout(15_000);
        InputStream in = new BufferedInputStream(s.getInputStream());
        OutputStream out = new BufferedOutputStream(s.getOutputStream());
        String requestLine = readLine(in);
        if (requestLine == null || requestLine.isEmpty()) return null;
        Map<String, String> headers = new HashMap<>();
        for (String line; (line = readLine(in)) != null && !line.isEmpty(); ) {
            int c = line.indexOf(':');
            if (c > 0) headers.put(line.substring(0, c).trim().toLowerCase(), line.substring(c + 1).trim());
        }
        String[] parts = requestLine.split(" ");
        String path = parts.length > 1 ? parts[1] : "/";
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);

        if (path.equals("/ws") && "websocket".equalsIgnoreCase(headers.getOrDefault("upgrade", ""))) {
            String key = headers.get("sec-websocket-key");
            if (key == null) return null;
            String accept;
            try {
                accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1")
                        .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
            } catch (Exception e) {
                throw new IOException(e);
            }
            out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                    + "Sec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            s.setSoTimeout(0);
            return new WebSocket(s, in, out);
        }

        if (!"GET".equals(parts[0]) && !"HEAD".equals(parts[0])) {
            respond(out, 405, "text/plain", "Method not allowed".getBytes(StandardCharsets.UTF_8));
        } else {
            byte[] body = null;
            String type = "application/octet-stream";
            if (path.equals("/") || path.equals("/index.html")) path = "/index.html";
            if (path.equals("/room.json")) {
                boolean local = s.getInetAddress() != null && s.getInetAddress().isLoopbackAddress();
                body = (local ? "{\"room\":\"" + roomCode + "\"}" : "{}").getBytes(StandardCharsets.UTF_8);
                type = "application/json";
            } else if (path.equals("/map.json")) {
                body = mapJson;
                type = "application/json";
            } else if (path.equals("/map.png")) {
                body = mapPng;
                type = "image/png";
            } else if (path.equals("/map-hd.png")) {
                body = mapHdPng;
                type = "image/png";
            } else if (path.startsWith("/icons/") && path.endsWith(".png")) {
                body = icons.get(path.substring(7, path.length() - 4));
                type = "image/png";
            } else if (path.matches("/cosmetics/[a-z]+_[0-9]+\\.png")) {
                Path f = assets.resolve("cosmetics").resolve(path.substring(11));
                if (Files.exists(f)) body = Files.readAllBytes(f);
                type = "image/png";
            } else if (path.startsWith("/assets/") && ASSET_FILES.contains(path.substring(8))) {
                Path f = assets.resolve(path.substring(8));
                if (Files.exists(f)) body = Files.readAllBytes(f);
                type = "image/png";
            } else {
                Path f = web.resolve(path.substring(1)).normalize();
                if (f.startsWith(web) && Files.isRegularFile(f)) {
                    body = Files.readAllBytes(f);
                    type = contentType(f.getFileName().toString());
                }
            }
            if (body == null) respond(out, 404, "text/plain", "Not found".getBytes(StandardCharsets.UTF_8));
            else respond(out, 200, type, body);
        }
        s.close();
        return null;
    }

    private static void respond(OutputStream out, int code, String type, byte[] body) throws IOException {
        String status = code == 200 ? "OK" : code == 404 ? "Not Found" : "Error";
        out.write(("HTTP/1.1 " + code + " " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        for (int c; (c = in.read()) >= 0; ) {
            if (c == '\n') return sb.toString();
            if (c != '\r') sb.append((char) c);
            if (sb.length() > 8192) throw new IOException("header too long");
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    private static String contentType(String name) {
        if (name.endsWith(".html")) return "text/html; charset=utf-8";
        if (name.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (name.endsWith(".css")) return "text/css; charset=utf-8";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".json")) return "application/json";
        if (name.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    // ================================================================== map data for the browser

    private static JObj rect(MapObject o) {
        return new JObj().put("name", o.name()).put("x", o.x()).put("y", o.y()).put("w", o.w()).put("h", o.h())
                .put("room", o.prop("room", "")).put("station", o.prop("station", ""));
    }

    private static JObj buildMapJson(TiledMap map) {
        TaskCatalog cat = new TaskCatalog(map);
        StringBuilder walk = new StringBuilder(map.width * map.height);
        for (int y = 0; y < map.height; y++)
            for (int x = 0; x < map.width; x++) walk.append(map.isWalkableCell(x, y) ? '1' : '0');
        List<JObj> solids = new ArrayList<>(), rooms = new ArrayList<>(), vents = new ArrayList<>(), spawns = new ArrayList<>();
        cat.solids.forEach(o -> solids.add(rect(o)));
        cat.rooms.forEach(o -> rooms.add(rect(o)));
        cat.vents.forEach(o -> vents.add(rect(o)));
        cat.spawns.forEach(o -> spawns.add(rect(o)));
        List<JObj> tasks = new ArrayList<>();
        for (TaskDef d : cat.tasks) {
            List<JObj> steps = new ArrayList<>();
            for (Step s : d.steps()) {
                steps.add(rect(s.station()).put("label", s.label()).put("game", s.game().name()).put("delay", s.delay()));
            }
            tasks.add(new JObj().put("id", d.id()).put("title", d.title()).put("kind", d.kind()).put("steps", steps));
        }
        JObj sabs = new JObj();
        for (SabotageType t : SabotageType.values()) {
            List<JObj> l = new ArrayList<>();
            cat.stations(t).forEach(o -> l.add(rect(o)));
            if (!l.isEmpty()) sabs.put(t.name(), l);
        }
        JObj types = new JObj();
        for (SabotageType t : SabotageType.values()) {
            types.put(t.name(), new JObj().put("title", t.title).put("critical", t.critical).put("help", t.help));
        }
        return new JObj().put("w", map.width).put("h", map.height).put("tile", map.tileW).put("walk", walk.toString())
                .put("solids", solids).put("rooms", rooms).put("vents", vents).put("spawns", spawns)
                .put("emergency", cat.emergency == null ? null : rect(cat.emergency)).put("tasks", tasks)
                .put("sabotages", sabs).put("sabotageTypes", types).put("drawStations", map.drawStations());
    }

    private static byte[] png(BufferedImage img) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        ImageIO.write(img, "png", b);
        return b.toByteArray();
    }

    // ================================================================== station icons

    // The reference sheet is a 3-column grid of cards (330x160, 10px gaps) starting at (10,60); the icon sits in the
    // left part of each card. Cut it out and make the white card transparent.
    private void cutIcons(BufferedImage sheet) throws IOException {
        for (int i = 0; i < STATIONS.length; i++) {
            int cx = 10 + (i % 3) * 340, cy = 60 + (i / 3) * 170;
            int x0 = cx + 6, y0 = cy + 22, w = 162, h = 118;
            if (x0 + w > sheet.getWidth() || y0 + h > sheet.getHeight()) break;
            BufferedImage icon = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
            icon.getGraphics().drawImage(sheet.getSubimage(x0, y0, w, h), 0, 0, null);
            clearBackground(icon);
            BufferedImage trimmed = trim(icon);
            if (trimmed != null) icons.put(STATIONS[i], png(trimmed));
        }
    }

    private static boolean isBackground(int argb) {
        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
        return r > 238 && g > 236 && b > 230;
    }

    private static void clearBackground(BufferedImage img) {
        int w = img.getWidth(), h = img.getHeight();
        boolean[] seen = new boolean[w * h];
        ArrayDeque<Integer> q = new ArrayDeque<>();
        for (int x = 0; x < w; x++) {
            q.add(x);
            q.add((h - 1) * w + x);
        }
        for (int y = 0; y < h; y++) {
            q.add(y * w);
            q.add(y * w + w - 1);
        }
        while (!q.isEmpty()) {
            int i = q.poll();
            if (seen[i]) continue;
            seen[i] = true;
            int x = i % w, y = i / w;
            if (!isBackground(img.getRGB(x, y))) continue;
            img.setRGB(x, y, 0);
            if (x > 0) q.add(i - 1);
            if (x < w - 1) q.add(i + 1);
            if (y > 0) q.add(i - w);
            if (y < h - 1) q.add(i + w);
        }
    }

    private static BufferedImage trim(BufferedImage img) {
        int minX = img.getWidth(), minY = img.getHeight(), maxX = -1, maxY = -1;
        for (int y = 0; y < img.getHeight(); y++)
            for (int x = 0; x < img.getWidth(); x++)
                if ((img.getRGB(x, y) >>> 24) > 0) {
                    minX = Math.min(minX, x);
                    minY = Math.min(minY, y);
                    maxX = Math.max(maxX, x);
                    maxY = Math.max(maxY, y);
                }
        if (maxX < 0) return null;
        return img.getSubimage(minX, minY, maxX - minX + 1, maxY - minY + 1);
    }
}
