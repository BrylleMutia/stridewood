# Stridewood

The words this project uses for its own ideas. What the game does is in `AGENTS.md`.

## Language

### Rewards for walking

**Reward popup**:
One of the three cards that celebrate a walk: the Wood popup, the goal card and the streak card.
_Avoid_: walking popup, celebration, reward modal

**Due**:
A **reward popup** the player has earned and not seen yet. It can be due without being **open**: another one is open, or the app is still connecting.
_Avoid_: pending, ready

**Open**:
The one **reward popup** on screen, from the moment it appears until the player closes it. It is no longer affected by what is **due**.
_Avoid_: up, visible, shown

### Building in the City

**Build mode**:
What the player is doing with buildings on the City tab right now: nothing, holding a **picked card**, having a building selected, or moving one.
_Avoid_: Selection, state

**Picked card**:
The inventory card the player has chosen to build with. It stays picked while copies remain, with or without a **ghost** on the lawn.
_Avoid_: Selected item, active card

**Ghost**:
The see-through preview of the **picked card** on the lawn, green where it can be built and red where it can't. Nothing is built or sent until it is confirmed.
_Avoid_: Preview, placeholder
