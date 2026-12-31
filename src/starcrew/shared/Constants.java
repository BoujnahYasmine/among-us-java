package starcrew.shared;

/** Every tunable number of the game in one place. */
public final class Constants {
    private Constants() {
    }

    public static final String GAME_TITLE = "STAR CREW";
    public static final int PROTOCOL_VERSION = 3;

    // network
    public static final int DEFAULT_PORT = 7777;
    public static final int TICK_RATE = 20;                 // server ticks per second
    public static final double TICK = 1.0 / TICK_RATE;
    public static final double INTERP_DELAY = 0.1;          // clients draw others 100 ms in the past
    public static final double PING_INTERVAL = 2.0;
    public static final int MAX_PLAYERS = 10;
    public static final int MIN_PLAYERS = 4;
    /** Set with --debug: lets the host start with 2 players. */
    public static boolean DEBUG = false;

    public static int minPlayers() {
        return DEBUG ? 2 : MIN_PLAYERS;
    }

    // world
    public static final int TILE = 24;
    public static final int SCALE = 2;                      // world render scale
    public static final int FRAME = 32;                     // player sprite frame size
    // feet hit box inside a 32x32 frame (x, y, w, h); a player's position is the bottom-centre of the frame
    public static final int FEET_X = 9, FEET_Y = 20, FEET_W = 14, FEET_H = 11;

    public static final double BASE_SPEED = 3 * TILE;       // pixels per second at 1x
    public static final double GHOST_SPEED_FACTOR = 1.5;
    public static final double BASE_VISION = 6 * TILE;      // radius at 1x
    public static final double LIGHTS_FACTOR = 0.25;
    public static final double USE_RANGE = 14;              // extra pixels around interaction zones
    public static final double REPORT_RANGE = 2.5 * TILE;
    public static final double VENT_RANGE = 1.2 * TILE;
    public static final double EMERGENCY_RANGE = 1.5 * TILE;

    // timings (seconds)
    public static final double START_COUNTDOWN = 5;
    public static final double ROLE_REVEAL_TIME = 5;
    public static final double VOTE_REVEAL_TIME = 4;
    public static final double EJECT_TIME = 7;
    public static final double FIRST_KILL_COOLDOWN = 10;
    public static final double SCAN_TIME = 8;
    public static final double HOLD_FIX_TIME = 3;
    public static final double CORE_FIX_TIME = 1;
    public static final double TOAST_TIME = 5;
    public static final int MAX_CHAT = 80;
    public static final int MAX_NAME = 10;

    // default settings
    public static final int DEF_IMPOSTORS = 1, DEF_EMERGENCIES = 1, DEF_EMERGENCY_COOLDOWN = 15;
    public static final int DEF_DISCUSSION = 60, DEF_VOTING = 60, DEF_KILL_COOLDOWN = 25, DEF_SABOTAGE_COOLDOWN = 30;
    public static final int DEF_COMMON = 1, DEF_LONG = 1, DEF_SHORT = 3;
    public static final double DEF_IMPOSTOR_VISION = 1.5;

    // Guardian Spirits (dead crewmates protecting the living)
    public static final int DEF_PROTECT_COOLDOWN = 30, DEF_PROTECT_DURATION = 10;
    public static final double PROTECT_RANGE = 3 * TILE;
    public static final double FIRST_PROTECT_COOLDOWN = 10;
}
