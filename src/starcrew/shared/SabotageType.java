package starcrew.shared;

/** The four sabotages. Critical ones have a countdown: if it reaches 0 the impostors win. */
public enum SabotageType {
    LIGHTS("Lights Out", false, 0, "Crew vision is reduced. Fix the breaker panel."),
    COMMS("Comms Jam", false, 0, "Task lists are scrambled. Retune the radio."),
    CORE("Core Overload", true, 45, "Two crew must hold BOTH core stabilizers at the same time!"),
    BREACH("Hull Breach", true, 40, "Seal both hull valves before the air runs out!");

    public final String title;
    public final boolean critical;
    public final double duration;
    public final String help;

    SabotageType(String title, boolean critical, double duration, String help) {
        this.title = title;
        this.critical = critical;
        this.duration = duration;
        this.help = help;
    }

    public static SabotageType parse(String s) {
        try {
            return valueOf(s.toUpperCase());
        } catch (Exception e) {
            return null;
        }
    }
}
