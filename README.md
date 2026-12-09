# BK After Effects Tools

Free panels for Adobe After Effects by **Bruna Korb Lamin**: a motion toolkit, Figma-style auto layout, an ease library and a one-click renderer.
They share one dark, compact design, scale with the panel width, and every button explains itself on hover.

| BK Motion Tools | BK Auto Layout | BK Ease | BK Render |
|:-:|:-:|:-:|:-:|
| ![BK Motion Tools](docs/bk-motion-tools.png) | ![BK Auto Layout](docs/bk-auto-layout.png) | ![BK Ease](docs/bk-ease.png) | ![BK Render](docs/bk-render.png) |

## Requirements

- After Effects 2020 or newer (tested on After Effects 2026)
- macOS or Windows. After Effects has no Linux version, so there is no Linux installer.

## Download

Each tool is a separate download. Get the one you want from the **[Releases page](../../releases/latest)**:

| Tool | Download |
|---|---|
| BK Motion Tools | `BKMotionTools-v2.0.0.zip` |
| BK Auto Layout | `BKAutoLayout-v2.0.0.zip` |
| BK Ease | `BKEase-v1.0.0.zip` |
| BK Render | `BKRender-v1.5.1.zip` (also needs FFmpeg, see below) |

(Or click the green **Code** button → **Download ZIP** to get everything at once.)

## Install

1. **Unzip** the download.
2. **Quit After Effects.**
3. Run the installer for your system:
   - **macOS:** double-click `install_mac.command`.
     If macOS says it can't be opened, right-click it → **Open** → **Open**.
     Or open Terminal, type `bash `, drag the file into the window and press Enter.
   - **Windows:** double-click `install_windows.bat`.
     If SmartScreen appears, click **More info** → **Run anyway**.
4. Open After Effects → **Window → Extensions** → pick the tool.

From the full download, you can install just one tool by naming it:
`bash install_mac.command BKMotionTools` or `install_windows.bat BKAutoLayout`.

The installer copies the panels to your user extensions folder and turns on Adobe's setting for unsigned extensions (`PlayerDebugMode`), which every free, unsigned CEP panel needs.

| | Extensions folder |
|---|---|
| macOS | `~/Library/Application Support/Adobe/CEP/extensions` |
| Windows | `%APPDATA%\Adobe\CEP\extensions` |

**Uninstall:** run `uninstall_mac.command` or `uninstall_windows.bat`.

**Manual install:** copy the folders inside `extensions/` into the folder above, then set `PlayerDebugMode` to `1` for `CSXS.9` to `CSXS.13`
(macOS: `defaults write com.adobe.CSXS.12 PlayerDebugMode 1`; Windows: registry `HKEY_CURRENT_USER\Software\Adobe\CSXS.12`).

## BK Motion Tools

A motion toolkit in one panel. Hover any button to see what it does and which modifier keys (Shift / Alt / Cmd) change it.

- **Ease:** In / Out / Both sliders that update the selected keyframes live, plus Ease, Hold and Auto bezier.
- **Keyframes:** copy and paste keys, or paste only the ease or only the values.
- **Anchor & Offset:** 9-point anchor grid, null at center, nulls on path points, and sequencing layers or keys by Amount / Step.
- **Tools:** Fill, Wiggle, Bounce, Clone keys, Fix keys time, Explode / Merge shapes, Arrange in grid, Center in parent, Duplicate precomp, Delete hidden layers, Precompose each, Cropped precomp, Loop, Vector / Text to shapes, Export GIF, Randomize keys, Stroke, Smooth.
- **My tools:** turn your own `.jsx` / `.jsxbin` scripts or `.ffx` presets into buttons.

GIF export needs ffmpeg (the GIF settings window can install it) and
*Settings → Scripting & Expressions → Allow Scripts to Write Files and Access Network*.

## BK Auto Layout

Figma-style auto layout for text, icons and shapes.

- **Make group:** select layers to wrap them in a box that resizes with its content. Layers that overlap become one group, using the shape behind them as the box; several separate pills become one group each. Select a group plus loose layers to add them to it: each new layer goes where you placed it on screen.
- **Order:** select a group to see its items in order; drag them, or use the arrows, to change the order. Select a master (or click **Edit master** on a pill) to reorder the pills; the rows keep their shape.
- Layout: horizontal, vertical, or **Wrap**, with **Wrap by**: **Auto** (keeps the rows you have), **Rows** (a number of rows), **Columns** (items per row, like a grid) or **Pixels** (a max width), plus Row gap. 9-point alignment, padding, gap and corner radius. Select a group and the panel shows its values: change them and the group updates live, no Effect Controls needed.
- **Merge masters:** select 2+ masters (or a master that holds masters) and click Nest groups: all their pills go into one master, keeping the rows and spacing you see.
- In a master group, **Gap between pills** and **Row gap** set the spacing between the pills; select a pill and click **Edit master spacing** to jump to it.
- Use your own shape as the box and keep its design, stable text height, lock the layout at a frame, snap to layout. **Save as default** makes the selected group's spacing the starting point for new groups.
- **Nest groups in a master:** put several pills into one wrapping layout. To add to an existing master, select the master plus the new pills or layers and click Make group (it shows "Add to master") or Nest groups. To turn one item of a master (or of any group with an invisible box) into its own group, select that item plus the new layers and click Make group: a layer placed on top of the item goes inside it, a layer next to it forms a new group with it, in the item's place.
- **Row of groups:** chain groups side by side, or duplicate a button and chain it.
- **Release (keep design):** removes Auto Layout's expressions and effects and deletes the master layers; everything stays exactly where it is.

## BK Ease

An ease library, like Flow: draw a curve, apply it to keyframes, and keep your eases organised.

- **Curve:** drag the two handles (Shift snaps them flat), or type / paste `cubic-bezier` values. The copy button copies all four in one line (`0.45, 0.00, 0.06, 1.00`). The orange dot previews the motion. The slider in the header makes the graph bigger or smaller; the eye icon hides it when you only need the library.
- **Apply** puts the curve on the selected keyframes: every span between selected neighbours, or both sides of a single key. Works on any property (position follows its motion path). **Read** loads the ease of the selected keys back into the editor.
- **Library:** every ease is a card with its curve and name (or a compact list). **Favorites** and **General** are always there; add a **folder per project** with the + tab.
- **★** keeps an ease in Favorites. The small **+** on a card saves it in General or any folder (an ease can live in several), and renames, duplicates or deletes it. You can also drag a card onto a tab.
- **Save curve (+)** stores the curve in the editor where you want it. Double-click any card to apply it straight away.
- **Coming from Flow?** The first time BK Ease opens it brings in your Flow libraries (General, plus a folder per extra library). Run it again from the ⋯ menu → Import from Flow, or Import a `.flow` file.
- **Export / Import** your library as a `.json` file to back it up or share it.

## BK Render

Renders comps to small, sharp **MP4 (H.264 / H.265), WebM, GIF or ProRes 4444** in one click.
After Effects renders a lossless file once, then FFmpeg makes every format you picked from it.

- **Queue:** select comps, set the options, **+ Add to queue**. Each item keeps its own settings. Click the BK logo to render the whole list. The queue is saved, even if you close After Effects.
- **File name:** empty = the comp's name. `[comp]` and `[date]` work as tags, e.g. `[comp]_v01`.
- **Relative path:** saved next to your `.aep`, e.g. `../Delivery/mp4` (folders are created).
- **Quality:** Low / Med / High, or **Max MB** to fit a size limit (ad specs, email, WhatsApp).
- **Keep transparency:** WebM, GIF and ProRes. Check transparent WebM in Chrome; QuickTime and VLC show a solid colour.
- **Cancel render** stops everything; unfinished items go back to the queue.

**BK Render needs FFmpeg** (free):
- **macOS:** install [Homebrew](https://brew.sh), then run `brew install ffmpeg` in Terminal.
- **Windows:** run `winget install Gyan.FFmpeg` in PowerShell, or download it from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/).
- Then open **SYSTEM** in the panel and click **Detect**, or paste the path to ffmpeg.

It also needs *Settings → Scripting & Expressions → Allow Scripts to Write Files and Access Network*.

## Troubleshooting

- **The panel isn't in Window → Extensions:** quit and reopen After Effects after installing. Check that the folder is in the extensions folder above and named exactly as in `extensions/`.
- **The panel is blank:** run the installer again; it turns on the unsigned-extensions setting.
- **BK Render says "FFmpeg not found":** open SYSTEM → Detect, or paste the full path to ffmpeg.
- **A button does nothing:** look for a message at the bottom of the panel. Most tools need a composition open and layers or keyframes selected.

## Change it, share it

These are the tools I use every day, shared with the community. They're MIT licensed: use them, change them, make your own versions, in personal or commercial work. Just keep the license file with the code.
Each panel is plain HTML/CSS/JavaScript (`index.html`, `css/`, `js/`) plus an ExtendScript file with the After Effects logic (`host/*.jsx`). Bug reports and ideas are welcome in **Issues**.

## Credits

© 2026 Bruna Korb Lamin. [MIT License](LICENSE).
The logo animation uses [lottie-web](https://github.com/airbnb/lottie-web) (MIT, see `extensions/*/js/lib/LOTTIE_LICENSE.md`).
