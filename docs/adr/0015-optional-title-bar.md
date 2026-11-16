# 0015 — Optional title bar

- Status: accepted
- Date: 2026-10-24

## Context

Inside a host application the viewer runs in an app that already has a title bar with its own name, record and window controls.
The viewer's blue title bar with logo, app name and file name repeats that, takes 48–56 px of height (by design and screen size) and clashes with
the host's design. Its controls (panel toggles, search, open, print, settings, save) still need a place.

## Decision

- **Host API:** a new prop `titleBar` (default `true`). With `false` the title bar is not rendered. The prop is
  also available through `mountViewer`. The demo app accepts `?titlebar=0` so the mode can be tried and tested.
- **Main menu:** a burger button at the top left opens a menu with Open file, Save as / Export, Print and Settings,
  with their keyboard shortcuts. It follows the WAI-ARIA menu button pattern (`MenuButton` in `ui.tsx`).
- **Placement per mode:**
  - PDF and images: the ribbon's tab row gets the menu and the left panel toggle on the left, search and the
    right panel toggle on the right. These were the title bar's most used controls and keep their positions.
  - DOCX, PPTX, XLSX, DXF and text files: the menu is the first control of the existing format bar.
  - Start screen, loading and errors: the menu floats in the top left corner.
- The file name and the unsaved-changes dot are not shown; the host shows the record and knows about changes through
  `onDocumentChange`.
- Save and print dispatch per mode lives in `documentActions.ts`, shared by the title bar, the menu and the keyboard
  shortcuts.

## Consequences

- No extra vertical space is used when the host hides the title bar; the ribbon row is the top edge of the viewer.
- Keyboard shortcuts work the same in both modes.
- Hosts that want the file name in the viewer keep the default.

## Alternatives considered

- **A slim toolbar replacing the title bar:** keeps one more row of height, which is what the host wants to avoid.
- **Putting every action into the ribbon as buttons:** the ribbon tabs are tool categories; document actions there
  would appear or disappear with the tab. Read-only formats have no ribbon at all.
- **A "More" (⋮) menu at the right, as in common table views:** the panel toggles and search fit the tab row
  directly; the remaining document actions are app-level and suit a menu at the start of the row, which is also
  where the user asked for it.
