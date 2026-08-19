import { gunzipSync, gzipSync } from "node:zlib";

type JsonObject = Record<string, unknown>;

const STICKER_SIZE = 512;

function staticValue(value: unknown): JsonObject {
  return { a: 0, k: value };
}

function transform(rotation = 0): JsonObject {
  return {
    ty: "tr",
    p: staticValue([0, 0]),
    a: staticValue([0, 0]),
    s: staticValue([100, 100]),
    r: staticValue(rotation),
    o: staticValue(100),
  };
}

function fill(name: string, color: number[], opacity = 100): JsonObject {
  return {
    ty: "fl",
    nm: name,
    c: staticValue(color),
    o: staticValue(opacity),
    r: 1,
  };
}

function ellipse(
  name: string,
  size: number[],
  position: number[],
  color: number[],
  opacity = 100,
): JsonObject {
  return {
    ty: "gr",
    nm: name,
    it: [
      {
        ty: "el",
        nm: name,
        p: staticValue(position),
        s: staticValue(size),
      },
      fill(`${name} fill`, color, opacity),
      transform(),
    ],
  };
}

function rotatedEllipse(
  name: string,
  size: number[],
  position: number[],
  rotation: number,
  color: number[],
): JsonObject {
  const group = ellipse(name, size, position, color);
  const items = group.it as JsonObject[];
  const groupTransform = items[items.length - 1];
  groupTransform.r = staticValue(rotation);
  return group;
}

function penguinShapes(): JsonObject[] {
  const navy = [0.055, 0.095, 0.14, 1];
  const navyDeep = [0.025, 0.05, 0.075, 1];
  const navyHighlight = [0.12, 0.18, 0.24, 1];
  const white = [0.97, 0.975, 0.96, 1];
  const whiteShadow = [0.84, 0.87, 0.88, 1];
  const eye = [0.015, 0.025, 0.035, 1];
  const eyeGlint = [1, 1, 1, 1];
  const orange = [1, 0.32, 0.02, 1];
  const orangeShadow = [0.62, 0.12, 0.015, 1];

  // The replacement deliberately has no hands or flippers. It is a single
  // upright mascot with a grounded belly and centered face.
  const details = [
    ellipse("penguin contact shadow", [330, 42], [256, 456], navyDeep, 24),
    ellipse("penguin body", [378, 412], [256, 257], navy),
    ellipse("penguin body highlight", [180, 290], [158, 214], navyHighlight, 18),
    ellipse("penguin face soft shadow", [330, 204], [256, 235], whiteShadow, 20),
    ellipse("penguin white belly", [252, 262], [256, 353], white),
    ellipse("penguin left face patch", [178, 210], [176, 220], white),
    ellipse("penguin right face patch", [178, 210], [336, 220], white),
    ellipse("penguin face bridge", [160, 156], [256, 235], white),
    ellipse("penguin belly soft shadow", [138, 182], [309, 363], whiteShadow, 16),
    ellipse("penguin left eye", [34, 58], [211, 218], eye),
    ellipse("penguin right eye", [34, 58], [301, 218], eye),
    ellipse("penguin left eye glint", [9, 14], [204, 207], eyeGlint),
    ellipse("penguin right eye glint", [9, 14], [294, 207], eyeGlint),
    ellipse("penguin beak lower", [66, 50], [256, 276], orangeShadow),
    ellipse("penguin beak", [92, 60], [256, 255], orange),
    ellipse("penguin beak highlight", [34, 13], [239, 244], [1, 0.55, 0.1, 1], 52),
  ];

  return details.reverse();
}

function shakePosition(duration: number): JsonObject {
  const frames = [
    [0, [0, 0, 0]],
    [duration * 0.16, [4, -2, 0]],
    [duration * 0.32, [-4, 2, 0]],
    [duration * 0.48, [3, 1, 0]],
    [duration * 0.64, [-2, -1, 0]],
    [duration * 0.82, [1, 1, 0]],
    [duration, [0, 0, 0]],
  ];

  return {
    a: 1,
    k: frames.map(([time, value]) => ({ t: time, s: value })),
    ix: 2,
  };
}

function isMascotLayer(layer: JsonObject): boolean {
  const name = String(layer.nm ?? "").toLowerCase();
  return (
    name.includes("goldace") ||
    name.includes("mascot") ||
    name.includes("penguin") ||
    name.includes("character")
  );
}

function createReplacementLayer(
  source: JsonObject,
  duration: number,
): JsonObject {
  return {
    ...source,
    nm: "embedded penguin artwork",
    ty: 4,
    shapes: penguinShapes(),
    ks: {
      o: staticValue(100),
      r: staticValue(0),
      p: shakePosition(duration),
      a: staticValue([0, 0, 0]),
      s: staticValue([100, 100, 100]),
    },
  };
}

export type ProcessedTgs = {
  content: Buffer;
  sourceLayerRemoved: boolean;
  note: string;
};

export function processTgs(content: Buffer): ProcessedTgs {
  let animation: JsonObject;

  try {
    animation = JSON.parse(gunzipSync(content).toString("utf8")) as JsonObject;
  } catch {
    throw new Error("This file is not a valid gzipped Telegram animated sticker.");
  }

  if (
    animation.w !== STICKER_SIZE ||
    animation.h !== STICKER_SIZE ||
    !Array.isArray(animation.layers)
  ) {
    throw new Error("Telegram animated stickers must use a 512 × 512 canvas.");
  }

  const layers = animation.layers as JsonObject[];
  const mascotIndex = layers.findIndex(isMascotLayer);
  const replacementIndex =
    mascotIndex >= 0
      ? mascotIndex
      : layers.findIndex((layer) => layer.ty === 4 || layer.ty === 0);

  if (replacementIndex < 0) {
    throw new Error(
      "Could not find a visual mascot layer in this sticker. Upload the original animated sticker file.",
    );
  }

  const duration = Number(animation.op ?? 60);
  layers[replacementIndex] = createReplacementLayer(
    layers[replacementIndex],
    Number.isFinite(duration) && duration > 0 ? duration : 60,
  );

  animation.layers = layers;
  delete animation.tgs;

  return {
    content: gzipSync(JSON.stringify(animation), { level: 9 }),
    sourceLayerRemoved: mascotIndex >= 0,
    note:
      mascotIndex >= 0
        ? "Original mascot layer removed and replaced in place; the rest of the animation remains intact."
        : "A visual layer was replaced because this sticker did not expose a mascot name.",
  };
}