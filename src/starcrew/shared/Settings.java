package starcrew.shared;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntConsumer;
import java.util.function.Supplier;

/** Game rules chosen by the host in the lobby. */
public final class Settings {
    public static final String[] KILL_DISTANCES = {"Short", "Normal", "Long"};
    public static final double[] KILL_DISTANCE_TILES = {1, 1.5, 2};
    public static final String[] TASK_BAR_MODES = {"Always", "Meetings", "Never"};

    public int impostors = Constants.DEF_IMPOSTORS;
    public boolean confirmEjects = true;
    public boolean anonymousVotes = false;
    public int emergencyMeetings = Constants.DEF_EMERGENCIES;
    public int emergencyCooldown = Constants.DEF_EMERGENCY_COOLDOWN;
    public int discussionTime = Constants.DEF_DISCUSSION;
    public int votingTime = Constants.DEF_VOTING;
    public double playerSpeed = 1;
    public double crewVision = 1;
    public double impostorVision = Constants.DEF_IMPOSTOR_VISION;
    public int killCooldown = Constants.DEF_KILL_COOLDOWN;
    public int killDistance = 1;
    public boolean visualTasks = true;
    public int taskBarUpdates = 0;
    public int commonTasks = Constants.DEF_COMMON;
    public int longTasks = Constants.DEF_LONG;
    public int shortTasks = Constants.DEF_SHORT;
    public boolean sabotages = true;
    public int sabotageCooldown = Constants.DEF_SABOTAGE_COOLDOWN;
    public boolean guardians = true;
    public int protectCooldown = Constants.DEF_PROTECT_COOLDOWN;
    public int protectDuration = Constants.DEF_PROTECT_DURATION;

    public double killRange() {
        return KILL_DISTANCE_TILES[killDistance] * Constants.TILE + Constants.TILE / 2.0;
    }

    public static int maxImpostors(int players) {
        return Math.max(1, Math.min(3, (players - 1) / 3));
    }

    /** Keeps every value inside its allowed range. */
    public void clamp(int players) {
        impostors = clamp(impostors, 1, maxImpostors(Math.max(players, 1)));
        emergencyMeetings = clamp(emergencyMeetings, 0, 5);
        emergencyCooldown = clamp(emergencyCooldown, 0, 60);
        discussionTime = clamp(discussionTime, 15, 120);
        votingTime = clamp(votingTime, 15, 300);
        playerSpeed = clamp(playerSpeed, 0.5, 3);
        crewVision = clamp(crewVision, 0.25, 5);
        impostorVision = clamp(impostorVision, 0.25, 5);
        killCooldown = clamp(killCooldown, 10, 60);
        killDistance = clamp(killDistance, 0, 2);
        taskBarUpdates = clamp(taskBarUpdates, 0, 2);
        commonTasks = clamp(commonTasks, 0, 2);
        longTasks = clamp(longTasks, 0, 3);
        shortTasks = clamp(shortTasks, 0, 5);
        sabotageCooldown = clamp(sabotageCooldown, 15, 60);
        protectCooldown = clamp(protectCooldown, 10, 60);
        protectDuration = clamp(protectDuration, 5, 30);
    }

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    private static double clamp(double v, double lo, double hi) {
        return Math.max(lo, Math.min(hi, Math.round(v * 100) / 100.0));
    }

    public JObj toJson() {
        return new JObj().put("impostors", impostors).put("confirmEjects", confirmEjects).put("anonymousVotes", anonymousVotes)
                .put("emergencyMeetings", emergencyMeetings).put("emergencyCooldown", emergencyCooldown)
                .put("discussionTime", discussionTime).put("votingTime", votingTime).put("playerSpeed", playerSpeed)
                .put("crewVision", crewVision).put("impostorVision", impostorVision).put("killCooldown", killCooldown)
                .put("killDistance", killDistance).put("visualTasks", visualTasks).put("taskBarUpdates", taskBarUpdates)
                .put("commonTasks", commonTasks).put("longTasks", longTasks).put("shortTasks", shortTasks)
                .put("sabotages", sabotages).put("sabotageCooldown", sabotageCooldown)
                .put("guardians", guardians).put("protectCooldown", protectCooldown).put("protectDuration", protectDuration);
    }

    public static Settings fromJson(JObj j) {
        Settings s = new Settings();
        if (j == null) return s;
        s.impostors = j.i("impostors", s.impostors);
        s.confirmEjects = j.bool("confirmEjects", s.confirmEjects);
        s.anonymousVotes = j.bool("anonymousVotes", s.anonymousVotes);
        s.emergencyMeetings = j.i("emergencyMeetings", s.emergencyMeetings);
        s.emergencyCooldown = j.i("emergencyCooldown", s.emergencyCooldown);
        s.discussionTime = j.i("discussionTime", s.discussionTime);
        s.votingTime = j.i("votingTime", s.votingTime);
        s.playerSpeed = j.num("playerSpeed", s.playerSpeed);
        s.crewVision = j.num("crewVision", s.crewVision);
        s.impostorVision = j.num("impostorVision", s.impostorVision);
        s.killCooldown = j.i("killCooldown", s.killCooldown);
        s.killDistance = j.i("killDistance", s.killDistance);
        s.visualTasks = j.bool("visualTasks", s.visualTasks);
        s.taskBarUpdates = j.i("taskBarUpdates", s.taskBarUpdates);
        s.commonTasks = j.i("commonTasks", s.commonTasks);
        s.longTasks = j.i("longTasks", s.longTasks);
        s.shortTasks = j.i("shortTasks", s.shortTasks);
        s.sabotages = j.bool("sabotages", s.sabotages);
        s.sabotageCooldown = j.i("sabotageCooldown", s.sabotageCooldown);
        s.guardians = j.bool("guardians", s.guardians);
        s.protectCooldown = j.i("protectCooldown", s.protectCooldown);
        s.protectDuration = j.i("protectDuration", s.protectDuration);
        return s;
    }

    public Settings copy() {
        return fromJson(toJson());
    }

    /** One editable line of the lobby settings panel. */
    public record Row(String label, Supplier<String> value, IntConsumer change) {
    }

    /** The rows shown in the lobby; {@code change(+1/-1)} edits the value (host only). */
    public List<Row> rows() {
        List<Row> r = new ArrayList<>();
        r.add(new Row("Impostors", () -> "" + impostors, d -> impostors += d));
        r.add(new Row("Confirm ejects", () -> onOff(confirmEjects), d -> confirmEjects = !confirmEjects));
        r.add(new Row("Anonymous votes", () -> onOff(anonymousVotes), d -> anonymousVotes = !anonymousVotes));
        r.add(new Row("Emergency meetings", () -> "" + emergencyMeetings, d -> emergencyMeetings += d));
        r.add(new Row("Emergency cooldown", () -> emergencyCooldown + "s", d -> emergencyCooldown += 5 * d));
        r.add(new Row("Discussion time", () -> discussionTime + "s", d -> discussionTime += 15 * d));
        r.add(new Row("Voting time", () -> votingTime + "s", d -> votingTime += 15 * d));
        r.add(new Row("Player speed", () -> times(playerSpeed), d -> playerSpeed += 0.25 * d));
        r.add(new Row("Crew vision", () -> times(crewVision), d -> crewVision += 0.25 * d));
        r.add(new Row("Impostor vision", () -> times(impostorVision), d -> impostorVision += 0.25 * d));
        r.add(new Row("Kill cooldown", () -> killCooldown + "s", d -> killCooldown += 5 * d));
        r.add(new Row("Kill distance", () -> KILL_DISTANCES[killDistance], d -> killDistance += d));
        r.add(new Row("Visual tasks", () -> onOff(visualTasks), d -> visualTasks = !visualTasks));
        r.add(new Row("Task bar updates", () -> TASK_BAR_MODES[taskBarUpdates], d -> taskBarUpdates += d));
        r.add(new Row("Common tasks", () -> "" + commonTasks, d -> commonTasks += d));
        r.add(new Row("Long tasks", () -> "" + longTasks, d -> longTasks += d));
        r.add(new Row("Short tasks", () -> "" + shortTasks, d -> shortTasks += d));
        r.add(new Row("Sabotages", () -> onOff(sabotages), d -> sabotages = !sabotages));
        r.add(new Row("Sabotage cooldown", () -> sabotageCooldown + "s", d -> sabotageCooldown += 5 * d));
        r.add(new Row("Guardian Spirits", () -> onOff(guardians), d -> guardians = !guardians));
        r.add(new Row("Protect cooldown", () -> protectCooldown + "s", d -> protectCooldown += 5 * d));
        r.add(new Row("Protect duration", () -> protectDuration + "s", d -> protectDuration += 5 * d));
        return r;
    }

    private static String onOff(boolean b) {
        return b ? "On" : "Off";
    }

    private static String times(double v) {
        return (v == Math.rint(v) ? String.valueOf((int) v) : String.valueOf(v)) + "x";
    }
}
