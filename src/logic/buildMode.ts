import { footprintLabel, getItem } from '../data/items';
import type { ItemId } from '../data/sets/types';
import {
  activeCityOf,
  available,
  boundsOf,
  moveItem,
  objectAt,
  placeItems,
  spareCards,
  tileAt,
  type Bounds,
  type CitySide,
  type GameData,
} from '../state/gameLogic';
import {
  confirmLabel,
  ghostHint,
  pathTap,
  placeTap,
  planBuilding,
  planLine,
  undoLots,
  type Built,
  type GhostPlan,
  type Lot,
} from './placePreview';
import { homeId, newHomes, type Home } from './residents';

/**
 * Build mode: what every tap and button for building in the City does, buying land and switching
 * the view included. `next` only decides: it returns the new state and what to do, and the screen
 * does it. `shown` is what a state looks like.
 */

export type Mode =
  | { kind: 'idle' }
  /**
   * A card picked to build. `at`: its ghost stands on this lot, and a second tap there builds it.
   * A path's `at` is where its line starts, `end` where it ends.
   */
  | { kind: 'picked'; itemId: ItemId; at?: Lot; end?: Lot }
  /** The object anchored on this lot, while it stands there (see `current`). */
  | { kind: 'selected'; itemId: ItemId; x: number; y: number }
  /** "Move" was tapped for the object on this lot: the next lot tapped is where it goes (or swaps). */
  | { kind: 'moving'; itemId: ItemId; x: number; y: number }
  /** Buying a strip of land: the side chosen so far, and the lawn it was opened on (see `current`). */
  | { kind: 'expanding'; side: CitySide | null; lawn: Bounds };

export const IDLE: Mode = { kind: 'idle' };

export interface BuildState {
  mode: Mode;
  /** The lawn in 3D or from above. */
  view: 'iso' | 'top';
}

export const START: BuildState = { mode: IDLE, view: 'iso' };

/** A point on the screen, passed on to the camera. */
interface Point {
  x: number;
  y: number;
}

/** Everything that can happen to build mode. */
export type BuildEvent =
  /** `lot` is null off the lawn. The map reports a tap anywhere on a building's ghost as its anchor. */
  | { type: 'tap'; lot: Lot | null; at: Point }
  /** The ghost was held, dragged and dropped on another lot. */
  | { type: 'drop'; lot: Lot }
  /** The ghost's ✓ and ✕. */
  | { type: 'confirm' }
  | { type: 'removeGhost' }
  /** An object was held and dragged in the top view. */
  | { type: 'drag'; from: Lot; to: Lot }
  /** A tap on an inventory card: picks it, or puts it down again. */
  | { type: 'card'; itemId: ItemId }
  | { type: 'putDown' }
  | { type: 'move' }
  | { type: 'cancelMove' }
  | { type: 'putAway' }
  | { type: 'undo'; built: Built }
  | { type: 'expand' }
  /** A strip or its button. Null is a tap beside the strips. */
  | { type: 'pickSide'; side: CitySide | null }
  | { type: 'cancelExpand' }
  /** The server sold the land. */
  | { type: 'bought' }
  | { type: 'switchView' }
  /** Another city is on screen. */
  | { type: 'city' }
  /** Something was built, moved or put away, here or on another phone. */
  | { type: 'townChanged' }
  | { type: 'leave' }
  | { type: 'return' }
  /** "Go to my city" after a pack, with its best building. */
  | { type: 'arrive'; itemId: ItemId };

export type Hint =
  | { about: 'ghost'; kind: 'path' | 'building'; plan: GhostPlan; line: boolean }
  /** A picked card without a ghost. */
  | { about: 'card'; itemId: ItemId }
  | { about: 'moving' }
  /** Nothing going on in the top view. */
  | { about: 'dragging' };

export type BuildToast =
  | { about: 'noRoom'; itemId: ItemId }
  /**
   * `short`: lots of a path line left empty because the tiles ran out. `movedIn`: beavers that found a
   * home. `needsPath`: a building nobody can live in yet.
   */
  | { about: 'built'; built: Built; short: number; movedIn: number; needsPath: boolean };

export type Todo =
  /** Beavers are about to move into these homes (`homeId`): the map lets them step out. Comes before the change itself. */
  | { do: 'welcome'; homes: string[] }
  | { do: 'place'; itemId: ItemId; lots: Lot[] }
  | { do: 'move'; from: Lot; to: Lot }
  | { do: 'putAway'; lots: Lot[] }
  | { do: 'endFirstHint' }
  | { do: 'vibrate'; kind: 'tick' | 'light' | 'medium' | 'warning' | 'success' }
  | { do: 'playBuild' }
  | { do: 'playTiles'; count: number }
  | { do: 'prepareExpand' }
  | { do: 'playExpand' }
  | { do: 'say'; hint: Hint }
  | { do: 'toast'; toast: BuildToast }
  /** The "built" toast goes: its Undo no longer fits what's on screen. */
  | { do: 'closeUndo' }
  | { do: 'zoomToBuild'; at: Point }
  | { do: 'recenter' };

export interface Decision {
  state: BuildState;
  /** In this order. */
  todo: Todo[];
}

/** A decision before the view is added. */
interface Step {
  mode: Mode;
  todo: Todo[];
}

const kindOf = (itemId: ItemId) => (getItem(itemId)?.kind === 'path' ? 'path' : 'building');

const vibrate = (kind: Extract<Todo, { do: 'vibrate' }>['kind']): Todo => ({ do: 'vibrate', kind });

/** What `event` does in `state`. `town` must be the store's current state, not one from the last render. */
export function next(state: BuildState, town: GameData, event: BuildEvent): Decision {
  const { mode, todo } = decide(current(state.mode, town), town, event);
  const view = viewAfter(state.view, event);
  // The same object when nothing changed, so the screen isn't drawn again.
  return { state: mode === state.mode && view === state.view ? state : { mode, view }, todo };
}

/** Ends a mode that no longer fits the town: changed here, on another phone, or found out in a refresh. */
function current(mode: Mode, town: Pick<Town, 'city' | 'cities' | 'activeCityId'>): Mode {
  if (mode.kind === 'expanding') return mode.lawn === boundsOf(town) ? mode : IDLE;
  if (mode.kind !== 'selected' && mode.kind !== 'moving') return mode;
  // By item, not by object: a refresh makes new objects of all of them.
  return tileAt(town, mode.x, mode.y)?.itemId === mode.itemId ? mode : IDLE;
}

function viewAfter(view: BuildState['view'], event: BuildEvent): BuildState['view'] {
  // The strips for sale and their taps are drawn in the 3D view.
  if (event.type === 'expand') return 'iso';
  if (event.type === 'switchView') return view === 'iso' ? 'top' : 'iso';
  return view;
}

function decide(mode: Mode, town: GameData, event: BuildEvent): Step {
  const stay: Step = { mode, todo: [] };
  switch (event.type) {
    case 'tap':
      // While land is for sale, only the strips can be tapped.
      if (mode.kind === 'expanding') return stay;
      return event.lot ? tapLot(mode, town, event.lot, event.at) : { mode: IDLE, todo: [] };
    case 'drop':
      return mode.kind === 'picked' ? showGhost(town, mode.itemId, { at: event.lot }) : stay;
    case 'confirm':
      return mode.kind === 'picked' && mode.at ? build(mode, town, mode.at) : stay;
    case 'removeGhost':
      return { mode: withoutGhost(mode), todo: [] };
    case 'leave':
      return { mode: withoutExpand(withoutGhost(mode)), todo: [] };
    case 'switchView':
      return { mode: withoutExpand(withoutGhost(mode)), todo: [vibrate('medium')] };
    case 'drag': {
      const { from, to } = event;
      if (mode.kind !== 'selected' && mode.kind !== 'moving') return moveTo(mode, town, from, to, mode);
      if (isOn(mode, from)) return moveTo(mode, town, from, to, { ...mode, ...to, kind: 'selected' });
      // Dropped on the selected or moving object: the two swap.
      return moveTo(mode, town, from, to, isOn(mode, to) ? { ...mode, ...from } : mode);
    }
    case 'card':
      return { mode: mode.kind === 'picked' && mode.itemId === event.itemId ? IDLE : { kind: 'picked', itemId: event.itemId }, todo: [] };
    case 'putDown':
      return { mode: IDLE, todo: [] };
    case 'move':
      return mode.kind === 'selected' ? { mode: { ...mode, kind: 'moving' }, todo: [] } : stay;
    case 'cancelMove':
      return mode.kind === 'moving' ? { mode: { ...mode, kind: 'selected' }, todo: [] } : stay;
    case 'putAway': {
      if (mode.kind !== 'selected') return stay;
      return { mode: IDLE, todo: [{ do: 'putAway', lots: [{ x: mode.x, y: mode.y }] }, vibrate('light'), { do: 'closeUndo' }] };
    }
    case 'undo': {
      const lots = undoLots(town, event.built);
      if (lots.length === 0) return stay;
      return { mode: lots.some((lot) => isOn(mode, lot)) ? IDLE : mode, todo: [{ do: 'putAway', lots }, vibrate('light')] };
    }
    case 'expand':
      return { mode: { kind: 'expanding', side: null, lawn: boundsOf(town) }, todo: [{ do: 'recenter' }, { do: 'prepareExpand' }] };
    case 'pickSide':
      return mode.kind === 'expanding' && event.side ? { mode: { ...mode, side: event.side }, todo: [vibrate('tick')] } : stay;
    case 'cancelExpand':
      return { mode: withoutExpand(mode), todo: [] };
    case 'bought':
      return { mode: withoutExpand(mode), todo: [vibrate('success'), { do: 'playExpand' }, { do: 'recenter' }] };
    case 'city':
      return { mode: IDLE, todo: [{ do: 'closeUndo' }] };
    case 'townChanged':
      // `current` has already ended what no longer fits.
      return stay;
    case 'return':
      // Its last free copies may have been recycled meanwhile.
      return mode.kind === 'picked' && available(town, mode.itemId) <= 0 ? { mode: IDLE, todo: [] } : stay;
    case 'arrive':
      return available(town, event.itemId) > 0 ? { mode: { kind: 'picked', itemId: event.itemId }, todo: [] } : stay;
  }
}

/** Is the selected or moving object anchored on `lot`? */
const isOn = (mode: Mode, lot: Lot): boolean =>
  (mode.kind === 'selected' || mode.kind === 'moving') && mode.x === lot.x && mode.y === lot.y;

/** The order of these checks matters: each one is there because it wins over those below it. */
function tapLot(mode: Mode, town: GameData, lot: Lot, at: Point): Step {
  if (mode.kind === 'moving') {
    if (isOn(mode, lot)) return { mode: { ...mode, kind: 'selected' }, todo: [] };
    // The tapped lot is where the moving object's anchor (its back corner) goes.
    return moveTo(mode, town, { x: mode.x, y: mode.y }, lot, { ...mode, ...lot, kind: 'selected' });
  }
  const path = mode.kind === 'picked' && kindOf(mode.itemId) === 'path';
  // Before anything standing there: a ghost that doesn't fit may share its lots.
  if (mode.kind === 'picked' && !path && placeTap(mode.at ?? null, lot) === 'build') return build(mode, town, lot);
  const occupant = objectAt(town, lot.x, lot.y);
  if (mode.kind === 'picked' && path) {
    const step = pathTap(mode.at ? { start: mode.at, end: mode.end } : null, lot);
    if (mode.at && (step === 'build' || step === 'build-one')) return build(mode, town, mode.at);
    // A line may end on a taken lot (a street up to a building); only a new start selects an object.
    if (mode.at && step === 'end') return showGhost(town, mode.itemId, { at: mode.at, end: lot });
    if (!occupant) return showGhost(town, mode.itemId, { at: lot });
  }
  // Any lot of a building selects the whole building (stored at its anchor).
  if (occupant) return { mode: { kind: 'selected', itemId: occupant.itemId, x: occupant.x, y: occupant.y }, todo: [vibrate('tick')] };
  if (mode.kind !== 'picked') return { mode: IDLE, todo: [] };
  const ghost = showGhost(town, mode.itemId, { at: lot });
  // Only for the first ghost: after that the player has the camera where they want it.
  return mode.at ? ghost : { ...ghost, todo: [{ do: 'zoomToBuild', at }, ...ghost.todo] };
}

/** Takes the ghost off the lawn; the card stays picked. */
const withoutGhost = (mode: Mode): Mode => (mode.kind === 'picked' && mode.at ? { kind: 'picked', itemId: mode.itemId } : mode);

const withoutExpand = (mode: Mode): Mode => (mode.kind === 'expanding' ? IDLE : mode);

const planOf = (town: Town, itemId: ItemId, at: Lot, end?: Lot): GhostPlan =>
  kindOf(itemId) === 'path' ? planLine(town, itemId, { start: at, end }) : planBuilding(town, itemId, at);

/** Puts the ghost somewhere, and says whether it can be built there. */
function showGhost(town: GameData, itemId: ItemId, { at, end }: { at: Lot; end?: Lot }): Step {
  const plan = planOf(town, itemId, at, end);
  return {
    mode: { kind: 'picked', itemId, at, end },
    todo: [
      vibrate(plan.build.length > 0 ? 'tick' : 'warning'),
      { do: 'say', hint: { about: 'ghost', kind: kindOf(itemId), plan, line: !!end } },
    ],
  };
}

/** Builds what the ghost at `at` shows: a building, a path's line, or its start lot alone. */
function build(mode: Extract<Mode, { kind: 'picked' }>, town: GameData, at: Lot): Step {
  const { itemId, end } = mode;
  const path = kindOf(itemId) === 'path';
  const plan = path ? planOf(town, itemId, at, end) : null;
  const { next: after, placed } = placeItems(town, itemId, plan ? plan.build : [at]);
  if (placed.length === 0) {
    const noRoom = !path && available(town, itemId) > 0;
    return { mode, todo: [vibrate('warning'), ...(noRoom ? [{ do: 'toast', toast: { about: 'noRoom', itemId } } as const] : [])] };
  }
  const short = plan ? plan.build.length + plan.missing.length - placed.length : 0;
  const homes = newHomes(town, after);
  const movedIn = homes.reduce((sum, home) => sum + home.beavers, 0);
  const needsPath = getItem(itemId)?.kind === 'building' && movedIn === 0;
  const built = { cityId: activeCityOf(town), itemId, lots: placed };
  const toast: Todo = { do: 'toast', toast: { about: 'built', built, short, movedIn, needsPath } };
  const feel: Todo[] = !path
    ? [vibrate('medium'), { do: 'playBuild' }, toast]
    : end
      ? [{ do: 'playTiles', count: placed.length }, vibrate('medium'), toast]
      : // One tile is a quick stamp: light, and no toast unless it brings beavers in.
        [{ do: 'playTiles', count: placed.length }, vibrate('light'), ...(movedIn > 0 ? [toast] : [])];
  return {
    // The card stays picked while copies remain, for the next one.
    mode: available(after, itemId) > 0 ? { kind: 'picked', itemId } : IDLE,
    todo: [...welcome(homes), { do: 'place', itemId, lots: placed }, { do: 'endFirstHint' }, ...feel],
  };
}

const welcome = (homes: Home[]): Todo[] => (homes.length > 0 ? [{ do: 'welcome', homes: homes.map(homeId) }] : []);

/** Moves the object on `from` to `to` (or swaps the two) and goes on as `landed`; if it can't, says why. */
function moveTo(mode: Mode, town: GameData, from: Lot, to: Lot, landed: Mode): Step {
  const after = moveItem(town, from.x, from.y, to.x, to.y);
  if (after) {
    const todo: Todo[] = [...welcome(newHomes(town, after)), { do: 'move', from, to }, vibrate('medium'), { do: 'closeUndo' }];
    return { mode: landed, todo };
  }
  const object = tileAt(town, from.x, from.y);
  return {
    mode,
    todo: [vibrate('warning'), ...(object ? [{ do: 'toast', toast: { about: 'noRoom', itemId: object.itemId } } as const] : [])],
  };
}

type Town = Pick<GameData, 'city' | 'cities' | 'activeCityId' | 'collection' | 'placedElsewhere'>;

export type CardButton = 'recycle' | 'move' | 'putAway' | 'cancelMove';

/** Plain data, so the screen can compare it as text. */
export interface Shown {
  ghost: (GhostPlan & { itemId: ItemId; at: Lot; confirmLabel: string }) | null;
  hint: Hint | null;
  /** The lot outlined on the map. */
  lot: Lot | null;
  /** The detail card. `left`: copies still to place, for a picked card only. */
  card: { itemId: ItemId; left?: number; buttons: CardButton[] } | null;
  /** Expand mode, with the side picked so far. */
  expand: { side: CitySide | null } | null;
  /** Nothing going on in the 3D view: the first-visit hint may show. */
  firstHint: boolean;
}

export function shown({ mode: last, view }: BuildState, town: Town): Shown {
  const mode = current(last, town);
  const nothing: Shown = { ghost: null, hint: null, lot: null, card: null, expand: null, firstHint: false };
  if (mode.kind === 'idle') return view === 'top' ? { ...nothing, hint: { about: 'dragging' } } : { ...nothing, firstHint: true };
  if (mode.kind === 'expanding') return { ...nothing, expand: { side: mode.side } };
  if (mode.kind === 'picked') {
    const { itemId, at, end } = mode;
    const kind = kindOf(itemId);
    const plan = at && planOf(town, itemId, at, end);
    return {
      ...nothing,
      ghost: at && plan ? { ...plan, itemId, at, confirmLabel: confirmLabel(getItem(itemId)!.name, kind, plan) } : null,
      hint: plan ? { about: 'ghost', kind, plan, line: !!end } : { about: 'card', itemId },
      card: { itemId, left: available(town, itemId), buttons: spareCards(town, itemId) > 0 ? ['recycle'] : [] },
    };
  }
  const moving = mode.kind === 'moving';
  return {
    ...nothing,
    hint: moving ? { about: 'moving' } : null,
    lot: { x: mode.x, y: mode.y },
    card: { itemId: mode.itemId, buttons: moving ? ['cancelMove'] : ['move', 'putAway'] },
  };
}

/** What the hint bubble says, and the screen reader for a ghost. */
export function hintText(hint: Hint): string {
  switch (hint.about) {
    case 'ghost':
      return ghostHint(hint.kind, hint.plan, hint.line);
    case 'moving':
      return 'Tap where it should go';
    case 'dragging':
      return 'Hold and drag to move · same-size buildings swap';
    case 'card': {
      if (kindOf(hint.itemId) === 'path') return 'Tap the lawn to build a path: its start, then its end';
      const size = footprintLabel(hint.itemId);
      // An L shape's label already ends in "lots" ("3 lots"), a rectangle's doesn't ("2×1").
      return size ? `Tap the lawn to build · needs ${size.replace(' lots', '')} free lots` : 'Tap an empty lot to build';
    }
  }
}

export function toastText(toast: BuildToast): { title: string; description?: string } {
  if (toast.about === 'noRoom') {
    const size = footprintLabel(toast.itemId);
    return {
      title: 'Doesn’t fit here',
      description: size ? `${getItem(toast.itemId)!.name} needs ${size} of free lawn from that lot.` : 'That lot is taken.',
    };
  }
  const { built, short, movedIn, needsPath } = toast;
  const n = built.lots.length;
  const name = getItem(built.itemId)!.name;
  const lines = [
    movedIn > 0 && `${movedIn === 1 ? '1 beaver' : `${movedIn} beavers`} moved in`,
    needsPath && 'Add a path next to it and beavers move in',
    short > 0 && `Out of tiles: ${short === 1 ? '1 lot' : `${short} lots`} left empty`,
  ].filter((line) => line !== false);
  return {
    title: n === 1 ? `${name} built` : `${n} ${name} tiles built`,
    description: lines.length > 0 ? lines.join('. ') : undefined,
  };
}
