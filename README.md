# STAR CREW (web edition)

An online multiplayer social-deduction game. You and your friends crew a space station, but 1–3 of you are secret impostors. It runs in the **browser**: one person runs the small Java server, and everyone (the host included) plays at `http://<host-ip>:7777`. Friends install nothing: a PC, laptop, **phone or tablet** with Chrome, Edge, Firefox or Safari is enough.

- **Server:** plain Java 17, no libraries. It runs the game rules and anti-cheat, and serves the web page plus WebSockets on one port.
- **Client:** HTML + CSS + JavaScript canvas in `web/`. No frameworks and no build step.

## Run it (host)
1. Install Java 17 or newer (`java -version`).
2. Double-click **`run.bat`**. It builds `StarCrew.jar`, starts the server, and opens the game in your browser. Keep the black window open while you play.
3. The window and the lobby show the **invite link**, like `http://10.40.26.4:7777/?room=ABCDEF`. Send it to your friends.

## The waiting room (lobby)
Everyone arrives in the Command Deck and can walk around while waiting. The lobby shows:
- every player's name and outfit, with a **crown** on the host;
- the **room code** and **invite link** (click it to copy);
- a chat for the waiting room.

Everyone can press **Customize** to change their look. Only the host can change the **Settings** and press **START**. START needs at least 4 players (2 with `--debug`), shows a 5-second countdown, and the host can cancel it. If the host leaves, the next player becomes host.

## Customizing your character
**Customize** opens a tabbed editor with an animated preview (turn it with the arrows):
| Tab | Choices |
|---|---|
| Colour | 10 colours. Each colour can be used by only one player; taken ones show the owner's name |
| Hats | Cap, Crown, Top Hat, Beanie, Party Hat, Headphones, Flower, Chef Hat |
| Outfits | Space Suit, Lab Coat, Captain, Overalls, Stripes |
| Masks | Goggles, Visor, Bandana, Star Glasses, Mustache |
| Accessories | Backpack, Scarf, Wings, Jetpack, Bow Tie, Star Pin |
| Skins | Classic, Metallic, Galaxy, Neon, Pastel, Shadow, Golden |

The dice button picks a random outfit. Your choice is saved in your browser and sent to the server. The server checks every item, so an invalid choice falls back to "none", and the server ignores changes once a game has started. Everyone sees your outfit in the world, the lobby, meetings, chat and the end screen.

**Adding more cosmetics:** add the name to `src/starcrew/shared/Cosmetics.java` (same order as the slot). Then either add a drawing function in `web/cosmetics.js`, or drop a picture in `assets/cosmetics/<slot>_<number>.png`, e.g. `hat_9.png`. The picture is 32x40: the character stands in the lower 32x32, with 8 px of head room. Pictures replace the drawn version automatically.

### Options (add them after `run.bat`, or to `java -jar StarCrew.jar`)
| Option | |
|---|---|
| `--debug` | Allow starting with 2 players, for testing alone. Open the link twice in two browser windows. A 1-impostor-vs-1-crew game keeps going instead of ending at once. |
| `--port 7778` | Use another port |
| `--code ABCDEF` | Choose the room code |
| `--no-browser` | Don't open the browser automatically |
| `--map path\to\map.tmx` | Use another Tiled map |

VS Code: Run and Debug → **Start STAR CREW server**.

## Friends joining
- **Same Wi-Fi:** open the invite link. The page asks for a name, and the room code is already filled in. Adding `&name=Sam` to the link joins straight away.
- **Different houses:** everyone installs the same free virtual-LAN app (**Tailscale**, **ZeroTier** or **Radmin VPN**) and joins the same network. The host's IP from that app then appears in the invite links. Port-forwarding TCP **7777** on the host's router also works.
- **Windows firewall:** the first time, Windows may ask the host whether Java may use the network. Click **Allow**.

## Graphics: Smooth or Pixel
The game looks smooth by default. The ship is painted at double resolution, and characters, outfits and station icons are smoothed with a pixel-art upscaling filter (Scale2x, applied twice), so edges are clean curves instead of square pixels. Your original artwork files are not changed. Prefer the retro look? Use **Graphics: Smooth / Pixel** in the main menu or the pause menu (ESC or &#9776;). The choice is saved in your browser.

## Controls
### Keyboard + mouse
| Key | Action |
|---|---|
| WASD / arrows | Move |
| E | Use (task, sabotage fix, emergency button) |
| R | Report a body |
| Q | Kill (impostor) |
| SPACE | Enter / exit a vent. A/D or ←/→ switch to a connected vent |
| TAB | Sabotage map (impostor) |
| F | Protect a living player (Guardian Spirit) |
| M | Big map (a mini-map is always top-left; click it too) |
| ENTER | Chat (lobby, ghosts). In meetings, just type |
| ESC | Close a panel / pause menu |

The on-screen USE / REPORT / KILL / VENT / SABOTAGE / PROTECT buttons are clickable too.

### Phones and tablets
Touch screens are detected automatically.
- **Joystick** (bottom-left): move in any direction; hold it to keep walking.
- **Big round buttons** (bottom-right): only the ones you can use right now appear. That's USE (tasks and fixes), EMERGENCY (at the button), REPORT (near a body), KILL (impostor, target in range; shows the cooldown), VENT, SABOTAGE, PROTECT (Guardian Spirit) and MAP.
- **&#9776;** opens the pause menu, with Resume and Leave game.
- Task mini-games work with your finger. Chat has a **Send** button.
- Landscape and portrait both work. Pinch-zoom, double-tap zoom and page scrolling are blocked during play. Lists like settings, meeting cards and chat still scroll.

## Rules
- **Crew** wins when the task bar is full or every impostor is voted out.
- **Impostors** win when they are as many as the living crew, or when a critical sabotage runs out.
- **Tasks:** stand in a glowing station's zone and press E to open its mini-game. Walking away or pressing ESC loses that step. Some tasks have several steps in different rooms. *Analyze Sample* needs 45 s between steps. *Body Scan* shows a green ring to others (visual tasks).
- **Kills** leave a body. Ghosts fly through walls, only talk to ghosts, and crew ghosts must still finish their tasks.
- **Guardian Spirits** (host setting, on by default): every dead crewmate, whether killed or ejected, can shield a living player.
  - Fly within 3 tiles of them and press **F** / **PROTECT**.
  - The shield lasts *Protect duration* (10 s by default). Then you wait *Protect cooldown* (30 s; 10 s right after you die).
  - An impostor who tries to kill a shielded player fails: the shield breaks with an animation, and the impostor's kill cooldown restarts.
  - Only the protected player and the ghosts see the shield bubble; the attacking impostor sees it break.
  - Meetings remove all shields.
  - The server checks everything: that you are a dead crewmate, the range, the cooldown, the target, and kill prevention.
- **No chat while playing:** living players cannot send or see chat during normal play. Ghosts have a private ghost chat that living players never receive. The server enforces this; it is not just hidden in the page.
- **Meetings** happen when someone reports a body (R) or presses the emergency button in the Command Deck (E). Play pauses and the meeting screen opens:
  1. **Discussion** (60 s by default, host setting 15-120 s): living players chat. A big countdown shows the time left. Votes are not accepted yet.
  2. When the timer hits zero, the chat **closes automatically** and **voting** opens (host setting 15-300 s). Pick a player or SKIP and confirm with ✔. You can vote once, and dead players can't vote.
  3. When everyone has voted or the time is up, the votes are revealed, with coloured dots or grey ones if votes are anonymous.
  4. The ejection animation shows who was ejected, or that nobody was (tie or skip majority). Then play resumes.
- **Sabotages:**
  - **Lights Out:** crew vision shrinks. Fix it by flipping the breakers in the Power Core.
  - **Comms Jam:** task lists are hidden. Fix it by retuning the radio in the Comms Array.
  - **Core Overload (critical, 45 s):** two players hold both stabilizers in the Power Core at the same time.
  - **Hull Breach (critical, 40 s):** seal the valves in Hydroponics and the Cargo Hold.
- **Lobby settings** (host only, everyone sees them): impostors, confirm ejects, anonymous votes, emergency meetings and cooldown, discussion and voting time, speed, crew and impostor vision, kill cooldown and distance, visual tasks, task bar updates, common/long/short task counts, sabotages and sabotage cooldown, **Guardian Spirits on/off, protect cooldown, protect duration**.

## How it works
- `GameServer` accepts HTTP and WebSocket connections on one port. It runs the game 20 times per second, moves every player from their key presses, and validates every kill, report, task step, vent, fix and vote.
- Each browser gets its **own snapshot**. Other players' roles are never sent to the crew, and living players never get ghosts' positions or ghost chat.
- The browser draws other players 100 ms in the past (smoothly interpolated). It predicts your own movement locally, so it feels instant.
- Messages are JSON over WebSocket (`HELLO`, `INPUT` with optional joystick `dx`/`dy`, `CUSTOMIZE`, `PROTECT`, `CHAT`, `STATE`, `SHIELD`, `MEETING`, `VOTE`, ...). Malformed messages are ignored. Protocol version 3, so an old cached page is told to reload.

```
web/                index.html, style.css, game.js (client), minigames.js (14 task mini-games), cosmetics.js (outfits)
assets/             players_sheet.png, task_stations.png, maps/station.tmx (+ optional welcome_no_text.png,
                    title_logo.png, press_enter.png: used by the welcome screen when present)
src/starcrew/
  Main.java         starts the server, prints the invite links, opens the browser
  server/           GameServer (connections + tick), ServerGame (rules), WebContent (HTTP files, map.json,
                    map.png, station icons), WebSocket (protocol), SPlayer
  shared/           Constants, Settings, Cosmetics, TaskCatalog, SabotageType, MiniGame, Json/JObj, map loading
  tools/            MapGenerator (rebuilds assets/maps/station.tmx)
```

## Editing the map
Open `assets/maps/station.tmx` in Tiled, or change `MapGenerator.java` and run *Regenerate map*. The game reads these object types:
- **`room`:** a named area.
- **`task`:** properties `task`, `step`, `kind` (common/long/short), `game` (HOLD, PROGRESS, SORT, PAIRS, PLUGS, ALIGN, TIMING, TARGETS, CODE, SCAN, START), `delay`, `room` and `station`.
- **`sabotage`:** properties `sabotage` (lights/comms/core/breach), `room` and `station`.
- **`vent`:** vents with the same name are connected.
- **`emergency`**, **`spawn`**, and **`solid`** (blocks movement, and draws a station icon when named after a station).
