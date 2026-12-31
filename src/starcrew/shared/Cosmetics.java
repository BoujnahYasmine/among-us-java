package starcrew.shared;

import java.util.List;

/**
 * The cosmetic catalogue. Item 0 of every slot is "none"/default. The browser draws each item
 * (web/cosmetics.js, same order); an optional picture assets/cosmetics/&lt;slot&gt;_&lt;id&gt;.png (32x40, the
 * character standing in the lower 32x32) replaces the drawn version.
 *
 * <p>To add an item: append its name here and either a drawer in cosmetics.js or a PNG in assets/cosmetics/.
 */
public final class Cosmetics {
    private Cosmetics() {
    }

    public static final String[] SLOTS = {"hat", "outfit", "mask", "accessory", "skin"};

    public static final List<List<String>> NAMES = List.of(
            List.of("None", "Cap", "Crown", "Top Hat", "Beanie", "Party Hat", "Headphones", "Flower", "Chef Hat"),
            List.of("None", "Space Suit", "Lab Coat", "Captain", "Overalls", "Stripes"),
            List.of("None", "Goggles", "Visor", "Bandana", "Star Glasses", "Mustache"),
            List.of("None", "Backpack", "Scarf", "Wings", "Jetpack", "Bow Tie", "Star Pin"),
            List.of("Classic", "Metallic", "Galaxy", "Neon", "Pastel", "Shadow", "Golden"));

    /** A full look: one item per slot. */
    public static int[] defaultLook() {
        return new int[SLOTS.length];
    }

    /** Copies a look from the client, replacing anything out of range with 0 (never trusts the browser). */
    public static int[] sanitize(List<Integer> look) {
        int[] out = defaultLook();
        if (look == null) return out;
        for (int i = 0; i < Math.min(out.length, look.size()); i++) {
            Integer v = look.get(i);
            out[i] = v != null && v >= 0 && v < NAMES.get(i).size() ? v : 0;
        }
        return out;
    }
}
