package starcrew.server;

import starcrew.shared.*;
import starcrew.shared.TaskCatalog.Step;
import starcrew.shared.TaskCatalog.TaskDef;
import starcrew.shared.map.MapObject;
import starcrew.shared.map.Spots;
import starcrew.shared.map.TiledMap;

import java.awt.geom.Rectangle2D;
import java.util.*;

/**
 * The authoritative game. Only the server tick thread touches it. Every client request is validated here;
 * each client gets its own snapshot ({@link #snapshotFor}) that never reveals other players' roles.
 */
public final class ServerGame {
    public enum Phase {LOBBY, ROLE_REVEAL, PLAYING, MEETING, VOTE_RESULT, GAME_OVER}

    /** Where messages go (implemented by {@link GameServer}). */
    public interface Outbox {
        void send(int playerId, JObj msg);

        void broadcast(JObj msg);
    }

    private record Body(int id, int victim, int color, double x, double y) {
    }

    private static final class Meeting {
        String reason;      // "report" or "emergency"
        int caller;
        int bodyColor = -1;
        double elapsed;
        double revealAt = -1;
        final Map<Integer, Integer> votes = new LinkedHashMap<>(); // voter -> target (-1 = skip)
    }

    final TiledMap map;
    final TaskCatalog cat;
    private final Spots spots;
    private final Outbox out;
    private final Random rng = new Random();

    Settings settings = new Settings();
    final Map<Integer, SPlayer> players = new LinkedHashMap<>();
    int hostId = -1;
    Phase phase = Phase.LOBBY;
    double time, phaseTime;
    double countdown = -1;
    boolean lobbyDirty = true;

    private final List<Body> bodies = new ArrayList<>();
    private int nextBodyId = 1;
    private final Set<Integer> knownDead = new HashSet<>();
    private SabotageType sab;
    private double sabLeft, sabCooldown, coreHold;
    private final Map<MapObject, Double> holdTime = new HashMap<>();
    private final Set<MapObject> sealed = new HashSet<>();
    private double emergencyTimer;
    private Meeting meeting;
    private int ejectedId = -1;
    private Boolean ejectedImpostor;
    private boolean tie;
    private int impostorsLeft;
    private double shownTaskBar;
    private JObj gameOver;

    public ServerGame(TiledMap map, Outbox out) {
        this.map = map;
        this.cat = new TaskCatalog(map);
        this.spots = new Spots(map);
        this.out = out;
        if (cat.tasks.isEmpty()) throw new IllegalStateException("The map has no task objects");
    }

    // ================================================================== lobby

    /** Returns null if the name is fine, else why not. */
    String checkName(String name, int except) {
        if (name.isEmpty()) return "Pick a name first.";
        for (SPlayer p : players.values()) {
            if (p.id != except && !p.left && p.name.equalsIgnoreCase(name)) return "The name \"" + name + "\" is already taken.";
        }
        return null;
    }

    static String cleanName(String s) {
        String n = s == null ? "" : s.replaceAll("[^A-Za-z0-9]", "");
        return n.length() > Constants.MAX_NAME ? n.substring(0, Constants.MAX_NAME) : n;
    }

    int freeColor(int wanted, int except) {
        for (int i = 0; i < 10; i++) {
            int c = Math.floorMod(wanted + i, 10);
            boolean taken = false;
            for (SPlayer p : players.values()) if (p.id != except && !p.left && p.color == c) taken = true;
            if (!taken) return c;
        }
        return 0;
    }

    SPlayer addPlayer(int id, String name, int color, List<Integer> look) {
        SPlayer p = new SPlayer(id, name, freeColor(color, -1));
        p.look = Cosmetics.sanitize(look);
        double[] s = spawnPoint(players.size());
        p.x = s[0];
        p.y = s[1];
        players.put(id, p);
        if (hostId < 0) hostId = id;
        settings.clamp(activeCount());
        lobbyDirty = true;
        out.broadcast(toast(name + " joined"));
        return p;
    }

    void removePlayer(int id) {
        SPlayer p = players.get(id);
        if (p == null) return;
        lobbyDirty = true;
        if (phase == Phase.LOBBY || phase == Phase.GAME_OVER) {
            players.remove(id);
            if (countdown >= 0 && activeCount() < Constants.minPlayers()) countdown = -1;
        } else {
            // in a game: the player dies silently, no body
            p.left = true;
            p.alive = false;
            p.vent = null;
            p.holding = null;
            p.tasks.clear();
            knownDead.add(id);
            if (meeting != null) meeting.votes.remove(id);
            checkWin();
        }
        out.broadcast(toast(p.name + " left the game."));
        out.broadcast(JObj.msg("PLAYER_LEFT").put("id", id));
    }

    int activeCount() {
        return (int) players.values().stream().filter(p -> !p.left).count();
    }

    /** Lobby only. Name must be free, colour must be free (colours are exclusive), cosmetics must exist. */
    void customize(int id, String name, int color, List<Integer> look) {
        SPlayer p = players.get(id);
        if (p == null || phase != Phase.LOBBY) return;
        String n = cleanName(name);
        if (!n.isEmpty() && checkName(n, id) == null) p.name = n;
        if (color >= 0 && color < 10 && freeColor(color, id) == color) p.color = color;
        if (look != null) p.look = Cosmetics.sanitize(look);
        lobbyDirty = true;
    }

    private static List<Integer> lookList(SPlayer p) {
        List<Integer> l = new ArrayList<>();
        for (int v : p.look) l.add(v);
        return l;
    }

    void updateSettings(int id, JObj s) {
        if (id != hostId || phase != Phase.LOBBY || s == null) return;
        settings = Settings.fromJson(s);
        settings.clamp(activeCount());
        lobbyDirty = true;
    }

    void requestStart(int id, boolean start) {
        if (id != hostId || phase != Phase.LOBBY) return;
        if (!start) {
            countdown = -1;
        } else if (activeCount() >= Constants.minPlayers()) {
            countdown = Constants.START_COUNTDOWN;
            out.broadcast(JObj.msg("COUNTDOWN").put("seconds", (int) countdown));
        }
        lobbyDirty = true;
    }

    JObj lobbyInfo() {
        List<JObj> list = new ArrayList<>();
        for (SPlayer p : players.values()) {
            if (p.left) continue;
            list.add(new JObj().put("id", p.id).put("name", p.name).put("color", p.color).put("host", p.id == hostId)
                    .put("ping", p.ping).put("look", lookList(p)));
        }
        return JObj.msg("LOBBY").put("players", list).put("settings", settings.toJson()).put("hostId", hostId)
                .put("countdown", countdown).put("min", Constants.minPlayers());
    }

    // ================================================================== game start / reset

    private void startGame() {
        List<SPlayer> list = new ArrayList<>(players.values());
        list.removeIf(p -> p.left);
        settings.clamp(list.size());
        Collections.shuffle(list, rng);
        for (int i = 0; i < list.size(); i++) list.get(i).impostor = i < settings.impostors;

        List<TaskDef> common = pool("common"), longs = pool("long"), shorts = pool("short");
        Collections.shuffle(common, rng);
        List<TaskDef> sharedCommon = common.subList(0, Math.min(settings.commonTasks, common.size()));
        for (SPlayer p : players.values()) {
            p.alive = true;
            p.tasks.clear();
            p.vent = null;
            p.holding = null;
            p.scanStart = -1;
            for (TaskDef d : sharedCommon) p.tasks.add(new SPlayer.TaskProgress(d));
            pick(p, longs, settings.longTasks);
            pick(p, shorts, settings.shortTasks);
            p.killCooldown = Constants.FIRST_KILL_COOLDOWN;
            p.protectedUntil = -1;
            p.protectedBy = -1;
            p.protectCooldown = 0;
            p.emergencyLeft = settings.emergencyMeetings;
        }
        bodies.clear();
        knownDead.clear();
        sab = null;
        sabCooldown = 10;
        emergencyTimer = settings.emergencyCooldown;
        meeting = null;
        gameOver = null;
        shownTaskBar = 0;
        placeAtSpawns();
        setPhase(Phase.ROLE_REVEAL);
        countdown = -1;
        for (SPlayer p : players.values()) {
            List<Integer> mates = new ArrayList<>();
            if (p.impostor) for (SPlayer q : players.values()) if (q.impostor) mates.add(q.id);
            out.send(p.id, JObj.msg("ROLE").put("role", p.impostor ? "impostor" : "crew").put("impostors", mates));
        }
    }

    private List<TaskDef> pool(String kind) {
        List<TaskDef> l = new ArrayList<>();
        for (TaskDef d : cat.tasks) if (d.kind().equals(kind)) l.add(d);
        return l;
    }

    private void pick(SPlayer p, List<TaskDef> pool, int count) {
        List<TaskDef> copy = new ArrayList<>(pool);
        Collections.shuffle(copy, rng);
        for (int i = 0; i < Math.min(count, copy.size()); i++) p.tasks.add(new SPlayer.TaskProgress(copy.get(i)));
    }

    private double[] spawnPoint(int i) {
        if (cat.spawns.isEmpty()) {
            MapObject c = cat.emergency != null ? cat.emergency : cat.rooms.isEmpty() ? cat.tasks.get(0).steps().get(0).station() : cat.rooms.get(0);
            double[] a = spots.accessPoint(c);
            return new double[]{a[0], a[1] + 11};
        }
        MapObject s = cat.spawns.get(i % cat.spawns.size());
        int round = i / cat.spawns.size();
        return new double[]{s.cx() + round * 8, s.y() + 20};
    }

    private void placeAtSpawns() {
        int i = 0;
        for (SPlayer p : players.values()) {
            double[] s = spawnPoint(i++);
            p.x = s[0];
            p.y = s[1];
            p.dir = SPlayer.DOWN;
            p.moving = false;
            p.vent = null;
            p.teleports++;
        }
    }

    void backToLobby(int id) {
        if (id != hostId || phase != Phase.GAME_OVER) return;
        players.values().removeIf(p -> p.left);
        for (SPlayer p : players.values()) {
            p.impostor = false;
            p.alive = true;
            p.tasks.clear();
            p.vent = null;
            p.holding = null;
        }
        bodies.clear();
        sab = null;
        meeting = null;
        placeAtSpawns();
        setPhase(Phase.LOBBY);
        lobbyDirty = true;
    }

    private void setPhase(Phase p) {
        phase = p;
        phaseTime = 0;
    }

    // ================================================================== tick

    void tick(double dt) {
        time += dt;
        phaseTime += dt;
        switch (phase) {
            case LOBBY -> {
                movePlayers(dt);
                if (countdown >= 0) {
                    int before = (int) Math.ceil(countdown);
                    countdown -= dt;
                    if ((int) Math.ceil(countdown) != before && countdown > 0) lobbyDirty = true;
                    if (countdown <= 0) startGame();
                }
            }
            case ROLE_REVEAL -> {
                if (phaseTime >= Constants.ROLE_REVEAL_TIME) setPhase(Phase.PLAYING);
            }
            case PLAYING -> {
                movePlayers(dt);
                for (SPlayer p : players.values()) {
                    if (p.vent == null) p.killCooldown = Math.max(0, p.killCooldown - dt);
                    p.protectCooldown = Math.max(0, p.protectCooldown - dt);
                }
                sabCooldown = Math.max(0, sabCooldown - dt);
                emergencyTimer = Math.max(0, emergencyTimer - dt);
                tickSabotage(dt);
                checkWin();
            }
            case MEETING -> tickMeeting(dt);
            case VOTE_RESULT -> {
                if (phaseTime >= Constants.EJECT_TIME) {
                    checkWin();
                    if (phase == Phase.VOTE_RESULT) resumeAfterMeeting();
                }
            }
            default -> {
            }
        }
    }

    private void movePlayers(double dt) {
        for (SPlayer p : players.values()) {
            if (p.left) continue;
            double dx = (p.inRight ? 1 : 0) - (p.inLeft ? 1 : 0), dy = (p.inDown ? 1 : 0) - (p.inUp ? 1 : 0);
            if (Math.hypot(p.inDx, p.inDy) > 0.2) { // touch joystick: any direction, full speed
                dx = p.inDx;
                dy = p.inDy;
            }
            if (p.vent != null || (dx == 0 && dy == 0)) {
                p.moving = false;
                continue;
            }
            double len = Math.hypot(dx, dy);
            dx /= len;
            dy /= len;
            boolean ghost = !p.alive;
            double step = Constants.BASE_SPEED * settings.playerSpeed * (ghost ? Constants.GHOST_SPEED_FACTOR : 1) * dt;
            if (Math.abs(dx) > Math.abs(dy)) p.dir = dx < 0 ? SPlayer.LEFT : SPlayer.RIGHT;
            else p.dir = dy < 0 ? SPlayer.UP : SPlayer.DOWN;
            p.moving = true;
            p.scanStart = -1;
            if (ghost) {
                p.x = Math.max(8, Math.min(map.pixelWidth() - 8, p.x + dx * step));
                p.y = Math.max(16, Math.min(map.pixelHeight() - 2, p.y + dy * step));
            } else {
                double nx = p.x + dx * step;
                if (!map.collides(TaskCatalog.feet(nx, p.y))) p.x = nx;
                double ny = p.y + dy * step;
                if (!map.collides(TaskCatalog.feet(p.x, ny))) p.y = ny;
            }
            if (p.holding != null && !TaskCatalog.inZone(p.holding, p.x, p.y)) p.holding = null;
        }
    }

    // ================================================================== actions (validated)

    void input(int id, boolean up, boolean down, boolean left, boolean right, double dx, double dy) {
        SPlayer p = players.get(id);
        if (p == null) return;
        p.inUp = up;
        p.inDown = down;
        p.inLeft = left;
        p.inRight = right;
        // analog direction from a touch joystick; clamp, ignore garbage
        if (!Double.isFinite(dx) || !Double.isFinite(dy)) dx = dy = 0;
        double len = Math.hypot(dx, dy);
        if (len > 1) {
            dx /= len;
            dy /= len;
        }
        p.inDx = dx;
        p.inDy = dy;
    }

    /** Guardian Spirit: a dead crewmate shields a living player for a while (server-validated). */
    void protect(int id, int targetId) {
        SPlayer g = players.get(id), t = players.get(targetId);
        if (phase != Phase.PLAYING || g == null || t == null || g == t) return;
        if (!settings.guardians || g.alive || g.impostor || g.left || g.protectCooldown > 0) return;
        if (!t.alive || t.left || Math.hypot(g.x - t.x, g.y - t.y) > Constants.PROTECT_RANGE + 12) return;
        t.protectedUntil = time + settings.protectDuration;
        t.protectedBy = g.id;
        g.protectCooldown = settings.protectCooldown;
        JObj fx = JObj.msg("SHIELD").put("kind", "cast").put("id", t.id).put("x", t.x).put("y", t.y);
        sendToShieldViewers(t, fx, -1);
        out.send(g.id, toast("You are protecting " + t.name + " for " + settings.protectDuration + "s."));
    }

    boolean isProtected(SPlayer p) {
        return p.protectedUntil > time;
    }

    /** Shield effects are seen by the protected player, the ghosts and (when it breaks) the attacker. */
    private void sendToShieldViewers(SPlayer target, JObj msg, int attacker) {
        for (SPlayer q : players.values()) {
            if (q.left) continue;
            if (q == target || !q.alive || q.id == attacker) out.send(q.id, msg);
        }
    }

    void kill(int id, int targetId) {
        SPlayer k = players.get(id), v = players.get(targetId);
        if (phase != Phase.PLAYING || k == null || v == null || k == v) return;
        if (!k.impostor || !k.alive || k.vent != null || k.killCooldown > 0) return;
        if (v.impostor || !v.alive || v.vent != null || v.left) return;
        if (Math.hypot(k.x - v.x, k.y - v.y) > settings.killRange() + 12) return;
        if (isProtected(v)) {
            // the shield absorbs the attack: no kill, the impostor's cooldown restarts, the shield breaks
            v.protectedUntil = -1;
            k.killCooldown = settings.killCooldown;
            sendToShieldViewers(v, JObj.msg("SHIELD").put("kind", "break").put("id", v.id).put("x", v.x).put("y", v.y), k.id);
            out.send(k.id, toast(v.name + " was protected by a Guardian Spirit!").put("alert", true));
            out.send(v.id, toast("A Guardian Spirit just saved your life!"));
            SPlayer guardian = players.get(v.protectedBy);
            if (guardian != null) out.send(guardian.id, toast("Your shield saved " + v.name + "!"));
            return;
        }
        v.alive = false;
        v.protectedUntil = -1;
        if (!v.impostor) v.protectCooldown = Constants.FIRST_PROTECT_COOLDOWN; // new Guardian Spirit
        v.holding = null;
        v.scanStart = -1;
        bodies.add(new Body(nextBodyId++, v.id, v.color, v.x, v.y));
        k.x = v.x;
        k.y = v.y;
        k.teleports++;
        k.killCooldown = settings.killCooldown;
        out.send(v.id, toast("You were killed! As a ghost you can still finish your tasks.").put("big", true));
        out.send(v.id, JObj.msg("KILLED").put("victimId", v.id).put("by", k.id));
        checkWin();
    }

    void report(int id, int bodyId) {
        SPlayer p = players.get(id);
        if (phase != Phase.PLAYING || p == null || !p.alive) return;
        for (Body b : bodies) {
            if (b.id == bodyId && Math.hypot(p.x - b.x, p.y - b.y) <= Constants.REPORT_RANGE + 16) {
                startMeeting(p, "report", b.color);
                return;
            }
        }
    }

    void emergency(int id) {
        SPlayer p = players.get(id);
        if (phase != Phase.PLAYING || p == null || !p.alive || cat.emergency == null) return;
        if (p.emergencyLeft <= 0 || emergencyTimer > 0 || (sab != null && sab.critical)) return;
        if (cat.emergency.distanceTo(p.x, p.y - 6) > Constants.EMERGENCY_RANGE + 12) return;
        p.emergencyLeft--;
        startMeeting(p, "emergency", -1);
    }

    void taskStep(int id, String taskId, int step) {
        SPlayer p = players.get(id);
        if (p == null || (phase != Phase.PLAYING)) return;
        for (SPlayer.TaskProgress t : p.tasks) {
            if (!t.def.id().equals(taskId) || t.done() || t.step != step) continue;
            Step s = t.def.steps().get(step);
            if (!TaskCatalog.inZone(s.station(), p.x, p.y)) return;
            if (time - t.lastDoneAt < s.delay() - 0.5) return;
            if (s.game() == MiniGame.SCAN && (p.scanStart < 0 || time - p.scanStart < Constants.SCAN_TIME - 0.6)) return;
            t.step++;
            t.lastDoneAt = time;
            p.scanStart = -1;
            if (t.done()) out.send(id, toast("Task complete: " + t.def.title()));
            checkWin();
            return;
        }
    }

    void scan(int id, boolean on) {
        SPlayer p = players.get(id);
        if (p == null || phase != Phase.PLAYING) return;
        if (!on) {
            p.scanStart = -1;
            return;
        }
        for (SPlayer.TaskProgress t : p.tasks) {
            if (t.done()) continue;
            Step s = t.def.steps().get(t.step);
            if (s.game() == MiniGame.SCAN && TaskCatalog.inZone(s.station(), p.x, p.y)) p.scanStart = time;
        }
    }

    void vent(int id, String action, int dirStep) {
        SPlayer p = players.get(id);
        if (phase != Phase.PLAYING || p == null || !p.impostor || !p.alive) return;
        switch (action) {
            case "enter" -> {
                if (p.vent != null) return;
                for (MapObject v : cat.vents) {
                    if (v.distanceTo(p.x, p.y - 6) <= Constants.VENT_RANGE) {
                        p.vent = v;
                        p.x = v.cx();
                        p.y = v.y() + 20;
                        p.teleports++;
                        p.moving = false;
                        p.holding = null;
                        pop(v);
                        return;
                    }
                }
            }
            case "exit" -> {
                if (p.vent == null) return;
                pop(p.vent);
                p.vent = null;
            }
            case "move" -> {
                if (p.vent == null) return;
                MapObject from = p.vent;
                List<MapObject> group = cat.vents.stream().filter(v -> v.name().equals(from.name())).toList();
                MapObject next = group.get(Math.floorMod(group.indexOf(from) + (dirStep < 0 ? -1 : 1), group.size()));
                p.vent = next;
                p.x = next.cx();
                p.y = next.y() + 20;
                p.teleports++;
            }
            default -> {
            }
        }
    }

    private void pop(MapObject v) {
        out.broadcast(JObj.msg("VENT_POP").put("x", v.cx()).put("y", v.cy()));
    }

    void sabotage(int id, String type) {
        SPlayer p = players.get(id);
        SabotageType t = SabotageType.parse(type);
        if (phase != Phase.PLAYING || p == null || !p.impostor || t == null) return;
        if (!settings.sabotages || sab != null || sabCooldown > 0 || cat.stations(t).isEmpty()) return;
        sab = t;
        sabLeft = t.duration;
        coreHold = 0;
        holdTime.clear();
        sealed.clear();
        out.broadcast(toast("SABOTAGE: " + t.title + "! " + t.help).put("alert", true));
    }

    void fix(int id, int stationIndex, boolean hold, boolean done) {
        SPlayer p = players.get(id);
        if (phase != Phase.PLAYING || p == null || !p.alive || sab == null) return;
        List<MapObject> stations = cat.stations(sab);
        if (stationIndex < 0 || stationIndex >= stations.size()) return;
        MapObject st = stations.get(stationIndex);
        if (!TaskCatalog.inZone(st, p.x, p.y)) return;
        if (sab == SabotageType.LIGHTS || sab == SabotageType.COMMS) {
            if (done) fixSabotage(p);
        } else {
            p.holding = hold ? st : null;
        }
    }

    private void tickSabotage(double dt) {
        if (sab == null) return;
        if (sab.critical) {
            sabLeft -= dt;
            if (sabLeft <= 0) {
                endGame(false, sab == SabotageType.CORE ? "The core overloaded." : "The station ran out of air.");
                return;
            }
        }
        List<MapObject> stations = cat.stations(sab);
        if (sab == SabotageType.CORE) {
            boolean all = true;
            for (MapObject st : stations) {
                boolean held = false;
                for (SPlayer p : players.values()) if (p.alive && p.holding == st) held = true;
                all &= held;
            }
            coreHold = all ? coreHold + dt : 0;
            if (coreHold >= Constants.CORE_FIX_TIME) fixSabotage(null);
        } else if (sab == SabotageType.BREACH) {
            for (SPlayer p : players.values()) {
                if (!p.alive || p.holding == null || sealed.contains(p.holding)) continue;
                double t = holdTime.merge(p.holding, dt, Double::sum);
                if (t >= Constants.HOLD_FIX_TIME) {
                    sealed.add(p.holding);
                    p.holding = null;
                }
            }
            if (sealed.containsAll(stations)) fixSabotage(null);
        }
    }

    private void fixSabotage(SPlayer by) {
        if (sab == null) return;
        out.broadcast(toast(sab.title + " fixed" + (by != null ? " by " + by.name : "") + "!"));
        sab = null;
        sabCooldown = settings.sabotageCooldown;
        for (SPlayer p : players.values()) p.holding = null;
    }

    // ================================================================== meetings

    private void startMeeting(SPlayer caller, String reason, int bodyColor) {
        meeting = new Meeting();
        meeting.reason = reason;
        meeting.caller = caller.id;
        meeting.bodyColor = bodyColor;
        if (sab != null && sab.critical) {
            out.broadcast(toast(sab.title + " was contained by the meeting."));
            sab = null;
            sabCooldown = settings.sabotageCooldown;
        }
        for (SPlayer p : players.values()) {
            p.vent = null;
            p.holding = null;
            p.scanStart = -1;
            p.moving = false;
            p.protectedUntil = -1; // meetings remove every shield
            if (!p.alive) knownDead.add(p.id);
        }
        if (settings.taskBarUpdates == 1) shownTaskBar = taskBar();
        setPhase(Phase.MEETING);
        out.broadcast(JObj.msg("MEETING").put("reason", reason).put("callerId", caller.id).put("bodyColor", bodyColor));
    }

    void vote(int id, int target) {
        SPlayer p = players.get(id);
        if (phase != Phase.MEETING || p == null || !p.alive || meeting.revealAt >= 0) return;
        if (meeting.elapsed < settings.discussionTime || meeting.votes.containsKey(id)) return;
        if (target >= 0) {
            SPlayer t = players.get(target);
            if (t == null || !t.alive) return;
        }
        meeting.votes.put(id, target);
        out.broadcast(JObj.msg("VOTED").put("voterId", id));
    }

    private void tickMeeting(double dt) {
        meeting.elapsed += dt;
        if (meeting.revealAt < 0) {
            boolean allVoted = players.values().stream().filter(p -> p.alive).allMatch(p -> meeting.votes.containsKey(p.id));
            boolean timeUp = meeting.elapsed >= settings.discussionTime + settings.votingTime;
            if ((allVoted && meeting.elapsed >= settings.discussionTime) || timeUp) meeting.revealAt = meeting.elapsed;
        } else if (meeting.elapsed - meeting.revealAt >= Constants.VOTE_REVEAL_TIME) {
            resolveMeeting();
        }
    }

    private void resolveMeeting() {
        Map<Integer, Integer> tally = new HashMap<>();
        for (int t : meeting.votes.values()) tally.merge(t, 1, Integer::sum);
        int best = tally.getOrDefault(-1, 0), out = -1;
        boolean isTie = false;
        for (var e : tally.entrySet()) {
            if (e.getKey() < 0) continue;
            if (e.getValue() > best) {
                best = e.getValue();
                out = e.getKey();
                isTie = false;
            } else if (e.getValue() == best && best > 0) {
                isTie = true;
            }
        }
        if (isTie) out = -1;
        tie = isTie;
        ejectedId = out;
        ejectedImpostor = null;
        SPlayer e = players.get(out);
        if (e != null) {
            e.alive = false;
            if (!e.impostor) e.protectCooldown = Constants.FIRST_PROTECT_COOLDOWN; // an ejected crewmate becomes a Guardian Spirit
            knownDead.add(e.id);
            if (settings.confirmEjects) ejectedImpostor = e.impostor;
        }
        impostorsLeft = (int) players.values().stream().filter(p -> p.alive && p.impostor).count();
        JObj votes = voteList(true);
        this.out.broadcast(JObj.msg("VOTE_RESULT").put("votes", votes.list("v")).put("ejectedId", ejectedId)
                .put("wasImpostor", ejectedImpostor).put("tie", tie));
        setPhase(Phase.VOTE_RESULT);
    }

    private JObj voteList(boolean forReveal) {
        List<Object> l = new ArrayList<>();
        for (var e : meeting.votes.entrySet()) {
            l.add(List.of(settings.anonymousVotes && forReveal ? -1 : e.getKey(), e.getValue()));
        }
        return new JObj().put("v", l);
    }

    private void resumeAfterMeeting() {
        bodies.clear();
        meeting = null;
        placeAtSpawns();
        for (SPlayer p : players.values()) {
            p.killCooldown = settings.killCooldown;
            p.holding = null;
        }
        emergencyTimer = settings.emergencyCooldown;
        setPhase(Phase.PLAYING);
    }

    // ================================================================== win checks

    double taskBar() {
        int total = 0, done = 0;
        for (SPlayer p : players.values()) {
            if (p.impostor || p.left) continue;
            for (SPlayer.TaskProgress t : p.tasks) {
                total += t.def.steps().size();
                done += Math.min(t.step, t.def.steps().size());
            }
        }
        return total == 0 ? 0 : done / (double) total;
    }

    private void checkWin() {
        if (phase != Phase.PLAYING && phase != Phase.VOTE_RESULT && phase != Phase.MEETING) return;
        long imps = players.values().stream().filter(p -> p.alive && p.impostor).count();
        long crew = players.values().stream().filter(p -> p.alive && !p.impostor).count();
        if (imps == 0) endGame(true, "Every impostor was found.");
        else if (phase == Phase.VOTE_RESULT && phaseTime < Constants.EJECT_TIME) return; // let the eject screen finish
        // debug (2-player tests): only when the crew is outnumbered or all dead, so 1 vs 1 can still play
        else if (Constants.DEBUG ? (crew == 0 || imps > crew) : imps >= crew) endGame(false, "The impostors outnumber the crew.");
        else if (taskBar() >= 1 - 1e-9) endGame(true, "All tasks were completed.");
    }

    private void endGame(boolean crewWins, String reason) {
        if (phase == Phase.VOTE_RESULT && phaseTime < Constants.EJECT_TIME) return;
        List<JObj> roles = new ArrayList<>();
        for (SPlayer p : players.values()) {
            roles.add(new JObj().put("id", p.id).put("name", p.name).put("color", p.color).put("impostor", p.impostor)
                    .put("alive", p.alive).put("left", p.left).put("look", lookList(p)));
        }
        gameOver = JObj.msg("GAME_OVER").put("crewWon", crewWins).put("reason", reason).put("roles", roles);
        sab = null;
        meeting = null;
        setPhase(Phase.GAME_OVER);
        lobbyDirty = true;
        out.broadcast(gameOver);
    }

    // ================================================================== chat

    void chat(int id, String text) {
        SPlayer p = players.get(id);
        if (p == null) return;
        String t = text == null ? "" : text.replaceAll("\\p{Cntrl}", "").strip();
        if (t.isEmpty()) return;
        if (t.length() > Constants.MAX_CHAT) t = t.substring(0, Constants.MAX_CHAT);
        JObj m = JObj.msg("CHAT").put("from", p.id).put("name", p.name).put("color", p.color).put("text", t)
                .put("look", lookList(p));
        if (canChatPublic(p)) {
            out.broadcast(m.put("ghost", false));
        } else if (!p.alive && (phase == Phase.PLAYING || phase == Phase.MEETING || phase == Phase.VOTE_RESULT)) {
            // private ghost chat: only other ghosts receive it
            m.put("ghost", true);
            for (SPlayer q : players.values()) if (!q.alive && !q.left) out.send(q.id, m);
        }
        // anything else (living players during play, after the discussion ended) is dropped
    }

    /** Public chat: lobby, game-over screen, and living players during a meeting's discussion phase only. */
    boolean canChatPublic(SPlayer p) {
        if (phase == Phase.LOBBY || phase == Phase.GAME_OVER) return true;
        return phase == Phase.MEETING && p.alive && meeting != null && meeting.elapsed < settings.discussionTime;
    }

    // ================================================================== snapshots

    /** Everything player {@code id} is allowed to know right now. */
    JObj snapshotFor(int id) {
        SPlayer v = players.get(id);
        JObj s = JObj.msg("STATE").put("time", time).put("phase", phase.name()).put("pt", phaseTime);
        boolean inGame = phase != Phase.LOBBY;
        List<JObj> ps = new ArrayList<>();
        List<JObj> roster = new ArrayList<>();
        for (SPlayer p : players.values()) {
            if (p.left) continue;
            boolean dead = !p.alive && (v == null || !v.alive || knownDead.contains(p.id) || phase == Phase.GAME_OVER);
            roster.add(new JObj().put("id", p.id).put("name", p.name).put("color", p.color).put("dead", dead)
                    .put("host", p.id == hostId).put("look", lookList(p)));
            boolean visible = p == v || !inGame || (p.alive && p.vent == null) || (!p.alive && v != null && !v.alive);
            if (phase == Phase.MEETING || phase == Phase.VOTE_RESULT || phase == Phase.ROLE_REVEAL) visible = p == v;
            if (!visible) continue;
            ps.add(new JObj().put("id", p.id).put("x", p.x).put("y", p.y).put("d", p.dir).put("m", p.moving)
                    .put("g", !p.alive && inGame).put("tp", p.teleports)
                    .put("sc", settings.visualTasks && p.scanStart >= 0)
                    // shields are seen only by the protected player and the ghosts
                    .put("pr", isProtected(p) && v != null && (v == p || !v.alive)));
        }
        s.put("players", ps).put("roster", roster);
        if (phase == Phase.PLAYING) {
            List<JObj> bs = new ArrayList<>();
            for (Body b : bodies) bs.add(new JObj().put("id", b.id).put("c", b.color).put("x", b.x).put("y", b.y));
            s.put("bodies", bs);
        }
        double bar = switch (settings.taskBarUpdates) {
            case 0 -> taskBar();
            case 1 -> shownTaskBar;
            default -> -1;
        };
        s.put("bar", bar);
        if (v != null) {
            JObj me = new JObj().put("imp", v.impostor && inGame).put("alive", v.alive).put("kc", v.killCooldown)
                    .put("em", v.emergencyLeft).put("emCd", emergencyTimer)
                    .put("vent", TaskCatalog.indexOf(cat.vents, v.vent)).put("sabCd", sabCooldown)
                    .put("scan", v.scanStart >= 0 ? time - v.scanStart : -1)
                    .put("guardian", inGame && !v.alive && !v.impostor && !v.left && settings.guardians)
                    .put("gaCd", v.protectCooldown)
                    .put("chat", canChatPublic(v) ? "public" : (!v.alive && inGame) ? "ghost" : "none");
            if (v.impostor && inGame) {
                List<Integer> mates = new ArrayList<>();
                for (SPlayer q : players.values()) if (q.impostor) mates.add(q.id);
                me.put("mates", mates);
            }
            List<JObj> ts = new ArrayList<>();
            for (SPlayer.TaskProgress t : v.tasks) {
                double ready = 0;
                if (!t.done()) ready = Math.max(0, t.def.steps().get(t.step).delay() - (time - t.lastDoneAt));
                ts.add(new JObj().put("id", t.def.id()).put("s", t.step).put("rd", ready));
            }
            me.put("tasks", ts);
            s.put("me", me);
        }
        if (sab != null) {
            List<Integer> seal = new ArrayList<>();
            List<MapObject> st = cat.stations(sab);
            for (int i = 0; i < st.size(); i++) if (sealed.contains(st.get(i))) seal.add(i);
            List<Integer> held = new ArrayList<>();
            for (int i = 0; i < st.size(); i++) {
                for (SPlayer p : players.values()) if (p.alive && p.holding == st.get(i)) held.add(i);
            }
            s.put("sab", new JObj().put("type", sab.name()).put("left", sabLeft).put("sealed", seal).put("held", held)
                    .put("core", coreHold));
        }
        if (meeting != null) {
            JObj m = new JObj().put("reason", meeting.reason).put("caller", meeting.caller).put("body", meeting.bodyColor)
                    .put("elapsed", meeting.elapsed).put("disc", settings.discussionTime).put("vote", settings.votingTime)
                    .put("voted", new ArrayList<>(meeting.votes.keySet()))
                    .put("revealed", meeting.revealAt >= 0);
            if (meeting.revealAt >= 0) m.put("votes", voteList(true).list("v"));
            s.put("meeting", m);
        }
        if (phase == Phase.VOTE_RESULT) {
            s.put("result", new JObj().put("ej", ejectedId).put("imp", ejectedImpostor).put("left", impostorsLeft)
                    .put("tie", tie).put("confirm", settings.confirmEjects));
        }
        if (phase == Phase.GAME_OVER && gameOver != null) s.put("over", gameOver);
        return s;
    }

    static JObj toast(String text) {
        return JObj.msg("TOAST").put("text", text);
    }

    // for tests
    Rectangle2D feetOf(int id) {
        SPlayer p = players.get(id);
        return TaskCatalog.feet(p.x, p.y);
    }
}
