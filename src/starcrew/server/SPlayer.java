package starcrew.server;

import starcrew.shared.TaskCatalog.TaskDef;
import starcrew.shared.map.MapObject;

import java.util.ArrayList;
import java.util.List;

/** The server's true state of one player. */
final class SPlayer {
    static final int DOWN = 0, UP = 4, LEFT = 8, RIGHT = 12; // first frame of each walk cycle

    final int id;
    String name;
    int color;
    int[] look = starcrew.shared.Cosmetics.defaultLook(); // hat, outfit, mask, accessory, skin (validated)
    int ping;

    boolean impostor;
    boolean alive = true;
    boolean left;           // disconnected during a game
    double x, y;
    int dir = DOWN;
    boolean moving;
    boolean inUp, inDown, inLeft, inRight;
    double inDx, inDy;      // analog joystick direction (touch screens); 0,0 when unused
    int teleports;          // bumps whenever the server moves the player instantly (clients snap)

    MapObject vent;
    double killCooldown;
    int emergencyLeft;
    double scanStart = -1;  // server time a scan started, -1 when not scanning
    MapObject holding;      // sabotage station held for a fix
    // Guardian Spirit
    double protectedUntil = -1; // server time until which kills on this player fail
    int protectedBy = -1;
    double protectCooldown;     // for dead crewmates: time until they can protect again
    final List<TaskProgress> tasks = new ArrayList<>();

    SPlayer(int id, String name, int color) {
        this.id = id;
        this.name = name;
        this.color = color;
    }

    boolean crew() {
        return !impostor;
    }

    /** One task of one player and how far along it is. */
    static final class TaskProgress {
        final TaskDef def;
        int step;
        double lastDoneAt = -1e9;

        TaskProgress(TaskDef def) {
            this.def = def;
        }

        boolean done() {
            return step >= def.steps().size();
        }
    }
}
