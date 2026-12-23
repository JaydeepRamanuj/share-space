# Design reference

The approved UI mockups for share-space. Build screens to match these. Where code and mockup disagree, the specs in [`../specs/`](../specs/) win on behaviour and the mockups win on layout and look.

Live canvas (owner access): https://claude.ai/artifact/WLhf6TE5Vt4SmPjC1xSKJc

## Screens

| Screen | Screenshot | Source |
|---|---|---|
| Home | [home.png](mockups/screenshots/home.png) | [Main.dc.html](mockups/source/Main.dc.html) |
| Room, computer | [room-desktop.png](mockups/screenshots/room-desktop.png) | [Room.dc.html](mockups/source/Room.dc.html) |
| Room, phone: join (nickname) | [room-phone-not-joined.png](mockups/screenshots/room-phone-not-joined.png) | [RoomPhone.dc.html](mockups/source/RoomPhone.dc.html) |
| Room, phone: feed | [room-phone-joined.png](mockups/screenshots/room-phone-joined.png) | same |
| Direct transfer, phone: PIN | [direct-phone-pin.png](mockups/screenshots/direct-phone-pin.png) | [DirectPin.dc.html](mockups/source/DirectPin.dc.html) |
| Direct transfer, phone: approve | [direct-phone-approve.png](mockups/screenshots/direct-phone-approve.png) | same |
| Direct transfer, phone: connected | [direct-phone-connected.png](mockups/screenshots/direct-phone-connected.png) | same |
| Direct transfer, computer: enter PIN | [direct-computer-enter.png](mockups/screenshots/direct-computer-enter.png) | [DirectDesktop.dc.html](mockups/source/DirectDesktop.dc.html) |
| Direct transfer, computer: waiting | [direct-computer-wait.png](mockups/screenshots/direct-computer-wait.png) | same |
| Direct transfer, computer: connected | [direct-computer-connected.png](mockups/screenshots/direct-computer-connected.png) | same |
| How it works | [how-it-works.png](mockups/screenshots/how-it-works.png) | [Learn.dc.html](mockups/source/Learn.dc.html) |

The `.dc.html` sources are design-canvas files. They need the canvas runtime to run, but their markup and inline styles are a reliable reference for spacing, colours and copy. The "Mockup only: simulate …" buttons exist only in the mockups.

## Notes for implementation

- The mockups use sample content (names, files, times). Real content comes from the room.
- The room link in the mockups uses `share-space.app` as a placeholder domain.
- The room duration control shows `30 min / 1 hour / Custom`. The decided options are in [`../decisions.md`](../decisions.md) (D-004) and win over the mockup.
- Design tokens and component mapping: [`../specs/10-ui.md`](../specs/10-ui.md).
