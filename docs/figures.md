<!-- Written by firmware/tools/gallery.mjs, do not edit by hand. -->
# Figures

Every agent on the display has a figure. The figure tells you which kind of agent it is, its movement tells you the state. There are 6 sets with three figures each. You choose the set on the display under Look, Figures.

| Set | Claude | Codex | Other agents |
| --- | --- | --- | --- |
| [Monsters](#monsters) | Zottel | Blitz | Glubsch |
| [Sea](#sea) | Qualli | Tropf | Zwicker |
| [Space](#space) | Ufo | Ringo | Marsi |
| [Ghosts](#ghosts) | Buh | Kuerbi | Flatter |
| [Treats](#treats) | Donni | Pilzi | Avo |
| [Classic](#classic) | Eule | Robbi | Kiesel |

The kind comes from the provider in T3 Code: Claude if its identifier contains "claude", Codex if it contains "codex". Every other agent, for example opencode, gets the third figure. The display does not show the names of the figures. They come from `firmware/looks/figuren.txt`.

## States

![The three figures of the set Monsters, moving in the states working, waiting, done, error and idle](images/figures.gif)

| State | What the figure does | Sign |
| --- | --- | --- |
| Working | Steps from one foot to the other and blinks now and then | none |
| Waiting | Hops, because it needs you | exclamation mark |
| Done | Breathes with closed eyes, now and then opens them and hops twice | check mark |
| Error | Stands on its head, now and then kicks its feet | cross |
| Idle | Sleeps and breathes, now and then wakes up, looks around or taps its feet, and yawns | a growing Z while it sleeps |

The color behind a figure depends on the state and on the colors you choose. These pictures use the colors Cyber in the tone Bold.

## Monsters

![The set Monsters: Zottel for Claude, Blitz for Codex and Glubsch for other agents, each in the states working, waiting, done, error and idle](images/figures-monsters.png)

## Sea

![The set Sea: Qualli for Claude, Tropf for Codex and Zwicker for other agents, each in the states working, waiting, done, error and idle](images/figures-sea.png)

## Space

![The set Space: Ufo for Claude, Ringo for Codex and Marsi for other agents, each in the states working, waiting, done, error and idle](images/figures-space.png)

## Ghosts

![The set Ghosts: Buh for Claude, Kuerbi for Codex and Flatter for other agents, each in the states working, waiting, done, error and idle](images/figures-ghosts.png)

## Treats

![The set Treats: Donni for Claude, Pilzi for Codex and Avo for other agents, each in the states working, waiting, done, error and idle](images/figures-treats.png)

## Classic

![The set Classic: Eule for Claude, Robbi for Codex and Kiesel for other agents, each in the states working, waiting, done, error and idle](images/figures-classic.png)

## Colors and fonts

Figures, colors and fonts can be combined as you like, in the same menu. Every color world has a bold and a calm tone.

![The five color worlds Lagoon, Deep sea, Algae, Jellyfish and Cyber, each in the tones Bold and Calm, with the five states](images/colors.png)

![The seven fonts of the display, each with a project, a title and a number](images/fonts.png)

## Making the pictures again

The figures are text, 16 x 16 characters each, in `firmware/looks/figuren.txt`. After a change there run:

```sh
python3 firmware/looks/looks.py
node firmware/tools/gallery.mjs
```

The second command makes all pictures in `docs/images/` and this page. It runs the interface of the firmware on the Mac, so it needs no display. It does need a C compiler, ESP-IDF, LVGL (`firmware/tools/fetch-vendor.sh`) and ffmpeg.
