import { buildAtlas } from "../game/textures";
import { TEX, RENDER, R_CUBE, itemDef } from "../game/blocks";

const cache = new Map<number, string>();

/** Renders an item to a data URL: isometric cube for blocks, flat sprite for items/plants. */
export function itemIconUrl(id: number): string {
  const hit = cache.get(id);
  if (hit) return hit;
  const atlas = buildAtlas().canvas;
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  const src = (tile: number): [number, number] => [(tile % 16) * 16, Math.floor(tile / 16) * 16];
  const isCube = id < 64 && RENDER[id] === R_CUBE;
  if (isCube) {
    const top = TEX[id * 4], side = TEX[id * 4 + 2], front = TEX[id * 4 + 3] >= 0 ? TEX[id * 4 + 3] : side;
    let [sx, sy] = src(top);
    g.setTransform(21 / 16, 10.5 / 16, -21 / 16, 10.5 / 16, 24, 6);
    g.drawImage(atlas, sx, sy, 16, 16, 0, 0, 16, 16);
    [sx, sy] = src(front);
    g.setTransform(21 / 16, 10.5 / 16, 0, 21 / 16, 3, 16.5);
    g.drawImage(atlas, sx, sy, 16, 16, 0, 0, 16, 16);
    g.fillStyle = "rgba(0,0,0,0.2)";
    g.fillRect(0, 0, 16, 16);
    [sx, sy] = src(side);
    g.setTransform(21 / 16, -10.5 / 16, 0, 21 / 16, 24, 27);
    g.drawImage(atlas, sx, sy, 16, 16, 0, 0, 16, 16);
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(0, 0, 16, 16);
  } else {
    const [sx, sy] = src(itemDef(id).tile);
    g.drawImage(atlas, sx, sy, 16, 16, 4, 4, 40, 40);
  }
  const url = c.toDataURL();
  cache.set(id, url);
  return url;
}

export function ItemIcon({ id, size = 32 }: { id: number; size?: number }) {
  return (
    <img
      src={itemIconUrl(id)}
      width={size}
      height={size}
      draggable={false}
      alt=""
      style={{ imageRendering: "pixelated", width: size, height: size }}
      className="pointer-events-none select-none"
    />
  );
}
