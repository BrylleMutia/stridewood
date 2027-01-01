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
  markTap,
  pathTap,
  placeTap,
  planBuilding,
  planLine,
  tiles,
  tilesOnLine,
  tilesToPutBack,
  undoLots,
  type Built,
  type GhostPlan,
  type Lot,
  type TakenUp,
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
  /** "Put away line" was tapped for the path tile on this lot: the line starts there and ends at `end`. */
  | { kind: 'marking'; itemId: ItemId; x: number; y: number; end?: Lot }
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
  /** Puts away what is selected, or the marked line. */
  | { type: 'putAway' }
  | { type: 'markLine' }
  | { type: 'cancelLine' }
  | { type: 'undo'; built: Built }
  | { type: 'putBack'; taken: TakenUp }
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
  /** `tiles`: how many are marked, null until the line has an end. */
  | { about: 'line'; tiles: number | null }
  /** Nothing going on in the top view. */
  | { about: 'dragging' };

export type BuildToast =
  | { about: 'noRoom'; itemId: ItemId }
  /**
   * `short`: lots of a path line left empty because the tiles ran out. `movedIn`: beavers that found a
   * home. `needsPath`: a building nobody can live in yet.
   */
  | { about: 'built'; built: Built; short: number; movedIn: number; needsPath: boolean }
  | { about: 'putAway'; taken: TakenUp };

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
  /** The toast with Undo goes: its Undo no longer fits what's on screen. */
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
  if (!isOnMap(mode)) return mode;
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
      return { mode: withoutLine(withoutExpand(withoutGhost(mode))), todo: [] };
    case 'switchView':
      return { mode: withoutLine(withoutExpand(withoutGhost(mode))), todo: [vibrate('medium')] };
    case 'drag': {
      const { from, to } = event;
      if (!isOnMap(mode)) return moveTo(mode, town, from, to, mode);
      if (isOn(mode, from)) return moveTo(mode, town, from, to, select(mode, to));
      if (!isOn(mode, to)) return moveTo(mode, town, from, to, mode);
      // Dropped on this very object: the two swap. A line ends, because its start moved.
      return moveTo(mode, town, from, to, mode.kind === 'moving' ? { ...mode, ...from } : select(mode, from));
    }
    case 'card':
      return { mode: mode.kind === 'picked' && mode.itemId === event.itemId ? IDLE : { kind: 'picked', itemId: event.itemId }, todo: [] };
    case 'putDown':
      return { mode: IDLE, todo: [] };
    case 'move':
      return mode.kind === 'selected' ? { mode: { ...mode, kind: 'moving' }, todo: [] } : stay;
    case 'cancelMove':
      return mode.kind === 'moving' ? { mode: select(mode), todo: [] } : stay;
    case 'markLine': {
      if (mode.kind !== 'selected' || kindOf(mode.itemId) !== 'path') return stay;
      return { mode: { ...mode, kind: 'marking' }, todo: [{ do: 'say', hint: { about: 'line', tiles: null } }] };
    }
    case 'cancelLine':
      return { mode: withoutLine(mode), todo: [] };
    case 'putAway': {
      if (mode.kind === 'marking' && mode.end) return putAwayLine(mode, town);
      if (mode.kind !== 'selected') return stay;
      return { mode: IDLE, todo: [{ do: 'putAway', lots: [{ x: mode.x, y: mode.y }] }, vibrate('light'), { do: 'closeUndo' }] };
    }
    case 'undo': {
      const lots = undoLots(town, event.built);
      if (lots.length === 0) return stay;
      return { mode: lots.some((lot) => isOn(mode, lot)) ? IDLE : mode, todo: [{ do: 'putAway', lots }, vibrate('light')] };
    }
    case 'putBack': {
      const back = tilesToPutBack(town, event.taken);
      if (back.length === 0) return stay;
      return { mode, todo: [...back.map((items) => ({ do: 'place', ...items }) as const), vibrate('light')] };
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

/** The modes about one object that stands on the map. */
type OnMap = Extract<Mode, { kind: 'selected' | 'moving' | 'marking' }>;

const isOnMap = (mode: Mode): mode is OnMap => mode.kind === 'selected' || mode.kind === 'moving' || mode.kind === 'marking';

/** Is the object this mode is about anchored on `lot`? */
const isOn = (mode: Mode, lot: Lot): boolean => isOnMap(mode) && mode.x === lot.x && mode.y === lot.y;

/** Only selected, where it stands or on the lot it went to. */
const select = ({ itemId, x, y }: OnMap, to: Lot = { x, y }): Mode => ({ kind: 'selected', itemId, x: to.x, y: to.y });

/** The order of these checks matters: each one is there because it wins over those below it. */
function tapLot(mode: Mode, town: GameData, lot: Lot, at: Point): Step {
  if (mode.kind === 'moving') {
    if (isOn(mode, lot)) return { mode: select(mode), todo: [] };
    // The tapped lot is where the moving object's anchor (its back corner) goes.
    return moveTo(mode, town, { x: mode.x, y: mode.y }, lot, select(mode, lot));
  }
  if (mode.kind === 'marking') {
    // Before anything standing there: a line may cross or end on a building.
    const step = markTap(lineOf(mode), lot);
    if (step === 'cancel') return { mode: select(mode), todo: [] };
    if (step === 'putAway') return putAwayLine(mode, town);
    const marked = { ...mode, end: lot };
    const hint: Hint = { about: 'line', tiles: tilesOnLine(town, lineOf(marked)).length };
    return { mode: marked, todo: [vibrate('tick'), { do: 'say', hint }] };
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

/** Stops marking; the tile it started on stays selected. */
const withoutLine = (mode: Mode): Mode => (mode.kind === 'marking' ? select(mode) : mode);

const lineOf = ({ x, y, end }: Extract<Mode, { kind: 'marking' }>) => ({ start: { x, y }, end });

/** Puts away the path tiles on the marked line, as they stand there now. */
function putAwayLine(mode: Extract<Mode, { kind: 'marking' }>, town: GameData): Step {
  const marked = tilesOnLine(town, lineOf(mode));
  const taken = { cityId: activeCityOf(town), tiles: marked };
  return {
    mode: IDLE,
    todo: [
      { do: 'putAway', lots: marked.map(({ x, y }) => ({ x, y })) },
      vibrate('medium'),
      { do: 'toast', toast: { about: 'putAway', taken } },
    ],
  };
}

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

export type CardButton = 'recycle' | 'move' | 'putAway' | 'markLine' | 'putAwayLine' | 'cancelMove' | 'cancelLine';

/** Plain data, so the screen can compare it as text. */
export interface Shown {
  ghost: (GhostPlan & { itemId: ItemId; at: Lot; confirmLabel: string }) | null;
  hint: Hint | null;
  /** The lot outlined on the map. */
  lot: Lot | null;
  /** The path tiles marked to be put away, once their line has an end. */
  marked: Lot[] | null;
  /** The detail card. `left`: copies still to place, for a picked card only. */
  card: { itemId: ItemId; left?: number; buttons: CardButton[] } | null;
  /** Expand mode, with the side picked so far. */
  expand: { side: CitySide | null } | null;
  /** Nothing going on in the 3D view: the first-visit hint may show. */
  firstHint: boolean;
}

export function shown({ mode: last, view }: BuildState, town: Town): Shown {
  const mode = current(last, town);
  const nothing: Shown = { ghost: null, hint: null, lot: null, marked: null, card: null, expand: null, firstHint: false };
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
  const { itemId, x, y } = mode;
  const chosen: Shown = { ...nothing, lot: { x, y } };
  if (mode.kind === 'moving') return { ...chosen, hint: { about: 'moving' }, card: { itemId, buttons: ['cancelMove'] } };
  if (mode.kind === 'marking') {
    const marked = mode.end ? tilesOnLine(town, lineOf(mode)).map((t) => ({ x: t.x, y: t.y })) : null;
    return {
      ...chosen,
      marked,
      hint: { about: 'line', tiles: marked && marked.length },
      card: { itemId, buttons: marked ? ['putAwayLine', 'cancelLine'] : ['cancelLine'] },
    };
  }
  return { ...chosen, card: { itemId, buttons: kindOf(itemId) === 'path' ? ['move', 'putAway', 'markLine'] : ['move', 'putAway'] } };
}

/** What the hint bubble says, and the screen reader for a ghost. */
export function hintText(hint: Hint): string {
  switch (hint.about) {
    case 'ghost':
      return ghostHint(hint.kind, hint.plan, hint.line);
    case 'moving':
      return 'Tap where it should go';
    case 'line':
      return hint.tiles === null ? 'Tap where the line ends' : `Tap the line to put away ${tiles(hint.tiles)}`;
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
  if (toast.about === 'putAway') return { title: `${tiles(toast.taken.tiles.length)} put away` };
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
