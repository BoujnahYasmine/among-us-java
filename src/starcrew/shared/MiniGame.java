package starcrew.shared;

/** The kinds of task panels. The map's task objects say which one each station uses ("game" property). */
public enum MiniGame {
    HOLD("Hold the button until the gauge is full"),
    PROGRESS("Start the transfer and keep the panel open"),
    SORT("Click the cells from the shortest to the tallest"),
    PAIRS("Find the matching pairs"),
    PLUGS("Drag each plug into the socket of the same colour"),
    ALIGN("Drag the slider into the green zone and let go"),
    TIMING("Press SPACE when the marker is in the green zone (3 times)"),
    TARGETS("Click every target before it disappears"),
    CODE("Type the code shown on the screen"),
    SCAN("Stand still while the scanner works"),
    START("Start the machine, then come back when it is ready"),
    SWITCHES("Flip every breaker to ON"),
    TUNE("Turn the dial until the two waves match"),
    STABILIZE("Hold the stabilizer");

    public final String help;

    MiniGame(String help) {
        this.help = help;
    }

    public static MiniGame parse(String s, MiniGame def) {
        if (s == null) return def;
        try {
            return valueOf(s.toUpperCase());
        } catch (Exception e) {
            return def;
        }
    }
}
