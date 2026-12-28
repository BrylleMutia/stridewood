# Stridewood

A walking game: steps drop Wood, Wood buys packs of cards, and cards become buildings in the player's city. These are the words we use for it in code, issues and docs.

## Building in the City

**Build mode**:
What the player is doing with buildings on the City tab right now: nothing, holding a **picked card**, having a building selected, or moving one.
_Avoid_: Selection, state

**Picked card**:
The inventory card the player has chosen to build with. It stays picked while copies remain, with or without a **ghost** on the lawn.
_Avoid_: Selected item, active card

**Ghost**:
The see-through preview of the **picked card** on the lawn, green where it can be built and red where it can't. Nothing is built or sent until it is confirmed.
_Avoid_: Preview, placeholder
