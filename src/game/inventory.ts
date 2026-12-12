// Inventory stacks, container operations and crafting helpers.
import { itemDef, RECIPES, type Recipe } from "./blocks";

export interface Stack {
  id: number;
  n: number;
  d?: number; // durability used
}
export type Slots = (Stack | null)[];

export const cloneStack = (s: Stack | null): Stack | null => (s ? { ...s } : null);
export const emptySlots = (n: number): Slots => new Array(n).fill(null);

export function addItem(slots: Slots, id: number, n: number, d?: number): number {
  const max = itemDef(id).stack;
  if (max > 1) {
    for (let i = 0; i < slots.length && n > 0; i++) {
      const s = slots[i];
      if (s && s.id === id && s.n < max) {
        const mv = Math.min(max - s.n, n);
        s.n += mv;
        n -= mv;
      }
    }
  }
  for (let i = 0; i < slots.length && n > 0; i++) {
    if (!slots[i]) {
      const mv = Math.min(max, n);
      slots[i] = { id, n: mv, ...(d ? { d } : {}) };
      n -= mv;
    }
  }
  return n;
}
export function countItem(slots: Slots, id: number) {
  let c = 0;
  for (const s of slots) if (s && s.id === id) c += s.n;
  return c;
}
export function removeItems(slots: Slots, id: number, n: number): boolean {
  if (countItem(slots, id) < n) return false;
  for (let i = slots.length - 1; i >= 0 && n > 0; i--) {
    const s = slots[i];
    if (s && s.id === id) {
      const mv = Math.min(s.n, n);
      s.n -= mv;
      n -= mv;
      if (s.n <= 0) slots[i] = null;
    }
  }
  return true;
}

const canStack = (a: Stack, b: Stack) => a.id === b.id && itemDef(a.id).stack > 1 && !a.d && !b.d;

/** Click logic for a single slot. Returns the new cursor stack. */
export function slotClick(slots: Slots, i: number, cursor: Stack | null, button: number): Stack | null {
  const s = slots[i];
  if (button !== 2) {
    if (!cursor) {
      slots[i] = null;
      return s;
    }
    if (!s) {
      slots[i] = cursor;
      return null;
    }
    if (canStack(s, cursor)) {
      const max = itemDef(s.id).stack;
      const mv = Math.min(max - s.n, cursor.n);
      s.n += mv;
      cursor.n -= mv;
      return cursor.n > 0 ? cursor : null;
    }
    slots[i] = cursor;
    return s;
  }
  if (!cursor) {
    if (!s) return null;
    const half = Math.ceil(s.n / 2);
    const take = { ...s, n: half };
    s.n -= half;
    if (s.n <= 0) slots[i] = null;
    return take;
  }
  if (!s) {
    slots[i] = { ...cursor, n: 1 };
    cursor.n--;
    return cursor.n > 0 ? cursor : null;
  }
  if (canStack(s, cursor) && s.n < itemDef(s.id).stack) {
    s.n++;
    cursor.n--;
    return cursor.n > 0 ? cursor : null;
  }
  slots[i] = cursor;
  return s;
}

/** Shift-click: move a stack from one slot list into another. */
export function quickMove(from: Slots, i: number, to: Slots, start = 0, end = to.length): void {
  const s = from[i];
  if (!s) return;
  const max = itemDef(s.id).stack;
  if (max > 1 && !s.d)
    for (let k = start; k < end && s.n > 0; k++) {
      const t = to[k];
      if (t && t.id === s.id && !t.d && t.n < max) {
        const mv = Math.min(max - t.n, s.n);
        t.n += mv;
        s.n -= mv;
      }
    }
  for (let k = start; k < end && s.n > 0; k++) {
    if (!to[k]) {
      to[k] = { ...s, n: Math.min(max, s.n) };
      s.n -= to[k]!.n;
    }
  }
  if (s.n <= 0) from[i] = null;
}

export function canCraft(r: Recipe, inv: Slots): boolean {
  for (const [id, n] of r.needs) if (countItem(inv, id) < n) return false;
  return true;
}
export function craftFromInventory(r: Recipe, inv: Slots): boolean {
  if (!canCraft(r, inv)) return false;
  const test = inv.map(cloneStack);
  for (const [id, n] of r.needs) removeItems(test, id, n);
  if (addItem(test, r.out, r.n) > 0) return false;
  for (const [id, n] of r.needs) removeItems(inv, id, n);
  addItem(inv, r.out, r.n);
  return true;
}
export const allRecipes = () => RECIPES;
