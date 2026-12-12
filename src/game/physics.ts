// AABB physics against the voxel grid + voxel raycasting.
import type { World } from "./world";
import { LIQUID } from "./blocks";

export interface Body {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  hw: number; h: number;
  onGround: boolean;
}

export function collides(world: World, x: number, y: number, z: number, hw: number, h: number): boolean {
  const e = 1e-3;
  const x0 = Math.floor(x - hw + e), x1 = Math.floor(x + hw - e);
  const y0 = Math.floor(y + e), y1 = Math.floor(y + h - e);
  const z0 = Math.floor(z - hw + e), z1 = Math.floor(z + hw - e);
  for (let yy = y0; yy <= y1; yy++)
    for (let zz = z0; zz <= z1; zz++)
      for (let xx = x0; xx <= x1; xx++) if (world.solidAt(xx, yy, zz)) return true;
  return false;
}

export function moveBody(world: World, b: Body, dt: number): { hitX: boolean; hitZ: boolean } {
  const steps = Math.max(1, Math.ceil((Math.max(Math.abs(b.vx), Math.abs(b.vy), Math.abs(b.vz)) * dt) / 0.4));
  const sdt = dt / steps;
  let hitX = false, hitZ = false;
  b.onGround = false;
  for (let s = 0; s < steps; s++) {
    let ny = b.y + b.vy * sdt;
    if (collides(world, b.x, ny, b.z, b.hw, b.h)) {
      if (b.vy < 0) {
        b.y = Math.floor(ny) + 1 + 1e-4;
        b.onGround = true;
      } else b.y = Math.floor(ny + b.h) - b.h - 1e-4;
      b.vy = 0;
    } else b.y = ny;
    const nx = b.x + b.vx * sdt;
    if (collides(world, nx, b.y, b.z, b.hw, b.h)) {
      b.x = b.vx > 0 ? Math.floor(nx + b.hw) - b.hw - 1e-4 : Math.floor(nx - b.hw) + 1 + b.hw + 1e-4;
      b.vx = 0;
      hitX = true;
    } else b.x = nx;
    const nz = b.z + b.vz * sdt;
    if (collides(world, b.x, b.y, nz, b.hw, b.h)) {
      b.z = b.vz > 0 ? Math.floor(nz + b.hw) - b.hw - 1e-4 : Math.floor(nz - b.hw) + 1 + b.hw + 1e-4;
      b.vz = 0;
      hitZ = true;
    } else b.z = nz;
  }
  return { hitX, hitZ };
}

export interface RayHit {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  dist: number;
  id: number;
}
export function raycast(world: World, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit | null {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tmx = dx > 0 ? (x + 1 - ox) * tdx : dx < 0 ? (ox - x) * tdx : Infinity;
  let tmy = dy > 0 ? (y + 1 - oy) * tdy : dy < 0 ? (oy - y) * tdy : Infinity;
  let tmz = dz > 0 ? (z + 1 - oz) * tdz : dz < 0 ? (oz - z) * tdz : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  for (let i = 0; i < 200; i++) {
    const id = world.getBlock(x, y, z);
    if (id !== 0 && !LIQUID[id]) return { x, y, z, nx, ny, nz, dist: t, id };
    if (tmx < tmy && tmx < tmz) {
      t = tmx; if (t > max) return null;
      x += sx; tmx += tdx; nx = -sx; ny = 0; nz = 0;
    } else if (tmy < tmz) {
      t = tmy; if (t > max) return null;
      y += sy; tmy += tdy; nx = 0; ny = -sy; nz = 0;
    } else {
      t = tmz; if (t > max) return null;
      z += sz; tmz += tdz; nx = 0; ny = 0; nz = -sz;
    }
  }
  return null;
}
