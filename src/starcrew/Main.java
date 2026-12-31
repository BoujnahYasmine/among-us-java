package starcrew;

import starcrew.server.GameServer;
import starcrew.server.WebContent;
import starcrew.shared.Constants;
import starcrew.shared.map.TiledMap;

import java.net.BindException;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * STAR CREW - web edition. Starts the game server; everyone (the host too) plays in a browser.
 * <pre>
 *   java -jar StarCrew.jar [--port 7777] [--code ABCDEF] [--map path/to/map.tmx] [--debug] [--no-browser]
 * </pre>
 * --debug lets the host start a game with only 2 players.
 */
public final class Main {
    public static void main(String[] args) throws Exception {
        System.setProperty("java.awt.headless", "true");
        int port = Constants.DEFAULT_PORT;
        String code = null;
        boolean openBrowser = true;
        Path root = findRoot();
        Path map = root.resolve("assets").resolve("maps").resolve("station.tmx");
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--port" -> port = Integer.parseInt(args[++i]);
                case "--code" -> code = args[++i];
                case "--map" -> map = Path.of(args[++i]);
                case "--debug" -> Constants.DEBUG = true;
                case "--no-browser" -> openBrowser = false;
                case "--server" -> openBrowser = false; // old option, still accepted
                default -> System.err.println("Unknown option " + args[i]);
            }
        }
        if (!Files.exists(map)) {
            System.err.println("Map not found: " + map.toAbsolutePath());
            System.exit(1);
        }
        TiledMap tiled = TiledMap.load(map, true);
        WebContent content = new WebContent(root.resolve("assets"), root.resolve("web"), tiled);
        GameServer server;
        try {
            server = new GameServer(tiled, content, port, code);
        } catch (BindException e) {
            System.err.println("Port " + port + " is already in use - is STAR CREW already running? Close it or use --port 7778.");
            System.exit(1);
            return;
        }

        String local = "http://localhost:" + port + "/?room=" + server.roomCode;
        System.out.println();
        System.out.println("  " + Constants.GAME_TITLE + " is running!" + (Constants.DEBUG ? "  (debug: 2 players can start)" : ""));
        System.out.println("  Room code: " + server.roomCode);
        System.out.println();
        System.out.println("  You:      " + local);
        for (String link : server.inviteLinks()) System.out.println("  Friends:  " + link);
        System.out.println();
        System.out.println("  The first player to join is the host. Keep this window open while you play (Ctrl+C to stop).");

        if (openBrowser) {
            String os = System.getProperty("os.name", "").toLowerCase();
            try {
                if (os.contains("win")) new ProcessBuilder("cmd", "/c", "start", "", local).start();
                else if (os.contains("mac")) new ProcessBuilder("open", local).start();
                else new ProcessBuilder("xdg-open", local).start();
            } catch (Exception ignored) {
                // no browser available: open the link by hand
            }
        }
        while (server.isRunning()) Thread.sleep(1000);
    }

    /** The project folder: the one that contains assets/ and web/ (current folder or next to the jar). */
    static Path findRoot() {
        Path cwd = Path.of("").toAbsolutePath();
        if (Files.isDirectory(cwd.resolve("assets")) && Files.isDirectory(cwd.resolve("web"))) return cwd;
        try {
            Path code = Path.of(Main.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            for (Path d = code; d != null; d = d.getParent()) {
                if (Files.isDirectory(d.resolve("assets")) && Files.isDirectory(d.resolve("web"))) return d;
            }
        } catch (Exception ignored) {
        }
        return cwd;
    }
}
