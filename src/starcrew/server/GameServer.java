package starcrew.server;

import starcrew.shared.Constants;
import starcrew.shared.JObj;
import starcrew.shared.NetUtil;
import starcrew.shared.map.TiledMap;

import java.io.EOFException;
import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Web game server. One port serves both the game page (HTTP) and the players' WebSocket connections.
 * One thread per connection reads JSON messages into a queue; a single tick thread (20/s) applies them to
 * {@link ServerGame}, advances the game and sends every browser its own STATE snapshot.
 */
public final class GameServer implements ServerGame.Outbox {
    public final String roomCode;
    public final int port;
    private final ServerGame game;
    private final WebContent content;
    private final ServerSocket socket;
    private final Map<Integer, Conn> conns = new ConcurrentHashMap<>();
    private final ConcurrentLinkedQueue<Runnable> inbox = new ConcurrentLinkedQueue<>();
    private final AtomicInteger nextId = new AtomicInteger(1);
    private final ScheduledExecutorService ticker = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "server-tick");
        t.setDaemon(true);
        return t;
    });
    private volatile boolean running = true;
    private double lobbyTimer, pingTimer;

    public GameServer(TiledMap map, WebContent content, int port, String code) throws IOException {
        this.port = port;
        this.content = content;
        this.roomCode = code != null ? code.toUpperCase() : randomCode();
        this.game = new ServerGame(map, this);
        content.setRoomCode(roomCode);
        this.socket = new ServerSocket(port);
        Thread accept = new Thread(this::acceptLoop, "server-accept");
        accept.start();
        long period = Math.round(1000.0 / Constants.TICK_RATE);
        ticker.scheduleAtFixedRate(this::tick, period, period, TimeUnit.MILLISECONDS);
    }

    private static String randomCode() {
        String letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        SecureRandom r = new SecureRandom();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 6; i++) sb.append(letters.charAt(r.nextInt(letters.length())));
        return sb.toString();
    }

    /** Links friends can open (one per network address of this computer). */
    public List<String> inviteLinks() {
        List<String> out = new ArrayList<>();
        for (String ip : NetUtil.localAddresses()) {
            String bare = ip.contains(" ") ? ip.substring(0, ip.indexOf(' ')) : ip;
            out.add("http://" + bare + ":" + port + "/?room=" + roomCode);
        }
        return out;
    }

    public boolean isRunning() {
        return running;
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket s = socket.accept();
                s.setTcpNoDelay(true);
                Thread t = new Thread(() -> serve(s), "server-conn");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void serve(Socket s) {
        try {
            WebSocket ws = content.handle(s);
            if (ws != null) new Conn(ws).readLoop();
        } catch (IOException e) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }
    }

    // ================================================================== tick thread

    private void tick() {
        if (!running) return;
        try {
            for (Runnable r; (r = inbox.poll()) != null; ) {
                try {
                    r.run();
                } catch (Exception e) {
                    System.err.println("Ignored bad request: " + e);
                }
            }
            game.tick(Constants.TICK);
            lobbyTimer -= Constants.TICK;
            if (game.lobbyDirty || lobbyTimer <= 0) {
                game.lobbyDirty = false;
                lobbyTimer = 1;
                broadcast(game.lobbyInfo().put("roomCode", roomCode).put("links", inviteLinks()));
            }
            pingTimer -= Constants.TICK;
            if (pingTimer <= 0) {
                pingTimer = Constants.PING_INTERVAL;
                broadcast(JObj.msg("PING").put("time", System.nanoTime() / 1_000_000L));
            }
            for (Conn c : conns.values()) c.sendState(game.snapshotFor(c.id).toString());
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public void send(int playerId, JObj msg) {
        Conn c = conns.get(playerId);
        if (c != null) c.send(msg.toString());
    }

    @Override
    public void broadcast(JObj msg) {
        String line = msg.toString();
        for (Conn c : conns.values()) c.send(line);
    }

    public void shutdown(String reason) {
        if (!running) return;
        running = false;
        String line = JObj.msg("CLOSED").put("reason", reason).toString();
        for (Conn c : conns.values()) {
            try {
                c.ws.sendText(line);
            } catch (IOException ignored) {
            }
            c.ws.close();
        }
        try {
            socket.close();
        } catch (IOException ignored) {
        }
        ticker.shutdown();
    }

    // ================================================================== requests (run on the tick thread)

    private void handle(Conn c, JObj m) {
        int id = c.id;
        switch (m.type()) {
            case "INPUT" -> game.input(id, m.bool("up", false), m.bool("down", false), m.bool("left", false), m.bool("right", false),
                    m.num("dx", 0), m.num("dy", 0));
            case "CHAT" -> game.chat(id, m.str("text", ""));
            case "CUSTOMIZE" -> game.customize(id, m.str("name", ""), m.i("color", -1), m.has("look") ? m.ints("look") : null);
            case "SETTINGS" -> game.updateSettings(id, m.obj("settings"));
            case "START" -> game.requestStart(id, true);
            case "CANCEL_START" -> game.requestStart(id, false);
            case "USE" -> {
                if ("emergency".equals(m.str("target", ""))) game.emergency(id);
            }
            case "TASK_STEP" -> game.taskStep(id, m.str("taskId", ""), m.i("step", -1));
            case "SCAN" -> game.scan(id, m.bool("on", false));
            case "KILL" -> game.kill(id, m.i("targetId", -1));
            case "PROTECT" -> game.protect(id, m.i("targetId", -1));
            case "REPORT" -> game.report(id, m.i("bodyId", -1));
            case "VENT" -> game.vent(id, m.str("action", ""), m.i("dir", 1));
            case "SABOTAGE" -> game.sabotage(id, m.str("type", ""));
            case "FIX" -> game.fix(id, m.i("station", -1), m.bool("hold", false), m.bool("done", false));
            case "VOTE" -> game.vote(id, "skip".equals(m.str("targetId", "")) ? -1 : m.i("targetId", -2));
            case "BACK_TO_LOBBY" -> game.backToLobby(id);
            case "PONG" -> {
                SPlayer p = game.players.get(id);
                if (p != null) p.ping = (int) Math.max(0, System.nanoTime() / 1_000_000L - (long) m.num("time", 0));
            }
            case "PING" -> send(id, JObj.msg("PONG").put("time", m.num("time", 0)));
            default -> System.err.println("Unknown message type: " + m.type());
        }
    }

    private void onDisconnect(int id) {
        boolean wasHost = id == game.hostId;
        game.removePlayer(id);
        if (wasHost) {
            game.hostId = game.players.values().stream().filter(p -> !p.left).mapToInt(p -> p.id).findFirst().orElse(-1);
            if (game.hostId >= 0) broadcast(ServerGame.toast(game.players.get(game.hostId).name + " is the new host."));
            game.lobbyDirty = true;
        }
    }

    // ================================================================== one browser

    private final class Conn {
        final WebSocket ws;
        final LinkedBlockingQueue<String> queue = new LinkedBlockingQueue<>();
        volatile String latestState;
        int id = -1;
        volatile boolean open = true;

        Conn(WebSocket ws) {
            this.ws = ws;
        }

        void readLoop() {
            try {
                String first = ws.readText();
                if (first == null) return;
                JObj hello = JObj.parse(first);
                if (!"HELLO".equals(hello.type()) || hello.i("version", -1) != Constants.PROTOCOL_VERSION) {
                    reject("Different game version - reload the page (Ctrl+F5).");
                    return;
                }
                if (!roomCode.equalsIgnoreCase(hello.str("roomCode", "").strip())) {
                    reject("Wrong room code.");
                    return;
                }
                CompletableFuture<String> result = new CompletableFuture<>();
                inbox.add(() -> {
                    String name = ServerGame.cleanName(hello.str("name", ""));
                    String why;
                    if (game.phase != ServerGame.Phase.LOBBY) why = "The game is in progress. Wait for the next round.";
                    else if (game.activeCount() >= Constants.MAX_PLAYERS) why = "The room is full.";
                    else why = game.checkName(name, -1);
                    if (why == null) {
                        id = nextId.getAndIncrement();
                        SPlayer p = game.addPlayer(id, name, hello.i("color", 0), hello.ints("look"));
                        conns.put(id, this); // after addPlayer, so WELCOME is the first thing this browser receives
                        send(JObj.msg("WELCOME").put("yourId", id).put("hostId", game.hostId).put("roomCode", roomCode)
                                .put("color", p.color).put("settings", game.settings.toJson()).put("links", inviteLinks())
                                .put("debug", Constants.DEBUG).toString());
                        game.lobbyDirty = true;
                    }
                    result.complete(why == null ? "" : why);
                });
                String why = result.get(10, TimeUnit.SECONDS);
                if (!why.isEmpty()) {
                    reject(why);
                    return;
                }
                Thread w = new Thread(this::writeLoop, "server-write");
                w.setDaemon(true);
                w.start();
                while (open) {
                    String text = ws.readText();
                    if (text == null) break;
                    JObj m;
                    try {
                        m = JObj.parse(text);
                    } catch (IllegalArgumentException bad) {
                        System.err.println("Ignored malformed message: " + bad.getMessage());
                        continue;
                    }
                    inbox.add(() -> handle(this, m));
                }
            } catch (EOFException | SocketException e) {
                // left
            } catch (Exception e) {
                if (open) System.err.println("Connection error: " + e);
            } finally {
                close();
            }
        }

        void send(String line) {
            if (open) queue.add(line);
        }

        /** STATE snapshots replace each other: only the newest unsent one is kept. */
        void sendState(String line) {
            latestState = line;
            if (open) queue.add("");
        }

        void writeLoop() {
            try {
                while (open) {
                    String line = queue.poll(500, TimeUnit.MILLISECONDS);
                    if (line == null) continue;
                    if (line.isEmpty()) {
                        line = latestState;
                        latestState = null;
                        if (line == null) continue;
                    }
                    ws.sendText(line);
                }
            } catch (Exception e) {
                close();
            }
        }

        void reject(String why) {
            try {
                ws.sendText(JObj.msg("REJECT").put("reason", why).toString());
            } catch (IOException ignored) {
            }
            open = false;
            ws.close();
        }

        void close() {
            open = false;
            ws.close();
            if (id >= 0 && conns.remove(id) != null && running) {
                int pid = id;
                inbox.add(() -> onDisconnect(pid));
            }
        }
    }
}
