export type MotionLayoutId =
  | "line"
  | "zig-zag"
  | "steps"
  | "stack"
  | "scatter"
  | "wave"
  | "arc"
  | "tilted"
  | "pyramid"
  | "big-small"
  | "edges"
  | "cascade"
  | "circle"
  | "around-person";

export type MotionDirection = "ltr" | "rtl";
export type MotionAlign = "left" | "center" | "right";

export type MotionWordMetrics = {
  id: string;
  width: number;
  height: number;
  fontSize: number;
  visualScale: number;
  lineIndex?: number;
  manualPosition?: { x: number; y: number };
};

export type MotionPlacement = {
  wordId: string;
  x: number;
  y: number;
  rotation: number;
  scale: number;
};

export type MotionIconMark = {
  x: number;
  y: number;
  width: number;
};

export type MotionLayoutDefinition = {
  id: MotionLayoutId;
  label: string;
  enabled: boolean;
  marks: readonly MotionIconMark[];
  place?: (
    words: readonly MotionWordMetrics[],
    options: MotionLayoutOptions,
    scale: number
  ) => MotionPlacement[];
};

export type MotionLayoutOptions = {
  frameWidth: number;
  frameHeight: number;
  direction: MotionDirection;
  align: MotionAlign;
  wordsPerLine: number;
  lineHeight?: number;
  anchorX?: number;
  anchorY?: number;
  seed: number;
  safeInsetRatio?: number;
  wordGapEm?: number;
};

export type MotionLayoutResult = {
  placements: MotionPlacement[];
  usedStackedFallback: boolean;
  scale: number;
  minimumReadableFontPx: number;
};

const dot = (x: number, y: number, width = 0.65): MotionIconMark => ({
  x,
  y,
  width,
});

const supported = (place: MotionLayoutDefinition["place"]): boolean => Boolean(place);

function visualOrder(
  words: readonly MotionWordMetrics[],
  direction: MotionDirection
): MotionWordMetrics[] {
  return direction === "rtl" ? [...words].reverse() : [...words];
}

function lineRows(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions
): MotionWordMetrics[][] {
  const rows: MotionWordMetrics[][] = [];
  const rowSize = Math.max(1, Math.floor(options.wordsPerLine));
  let row: MotionWordMetrics[] = [];
  let currentLineIndex: number | undefined;
  for (const word of words) {
    const newExplicitLine =
      word.lineIndex !== undefined &&
      currentLineIndex !== undefined &&
      word.lineIndex !== currentLineIndex;
    if (newExplicitLine || (word.lineIndex === undefined && row.length >= rowSize)) {
      rows.push(options.direction === "rtl" ? row.reverse() : row);
      row = [];
    }
    row.push(word);
    currentLineIndex = word.lineIndex;
  }
  if (row.length > 0) rows.push(options.direction === "rtl" ? row.reverse() : row);
  return rows;
}

function wordGap(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale = 1
): number {
  return Math.max(
    2,
    Math.max(...words.map((word) => word.fontSize * word.visualScale)) *
      (options.wordGapEm ?? 0.2)
  ) * scale;
}

function lineVerticalGap(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): number {
  const maxFontPx =
    Math.max(...words.map((word) => word.fontSize * word.visualScale)) * scale;
  return Math.max(
    wordGap(words, options, scale) * 1.4,
    maxFontPx * Math.max(0, (options.lineHeight ?? 1.1) - 1)
  );
}

function positionedWords(
  ordered: readonly MotionWordMetrics[],
  xPositions: readonly number[],
  yPositions: readonly number[],
  scale: number
): MotionPlacement[] {
  return ordered.map((word, index) => ({
    wordId: word.id,
    x: word.manualPosition?.x ?? xPositions[index],
    y: word.manualPosition?.y ?? yPositions[index],
    rotation: 0,
    scale,
  }));
}

function linePlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const rows = lineRows(words, options);
  const gap = wordGap(words, options);
  const rowWidths = rows.map((row) =>
    row.reduce((sum, word) => sum + word.width * word.visualScale * scale, 0) +
    Math.max(0, row.length - 1) * gap * scale
  );
  const rowHeights = rows.map((row) =>
    Math.max(...row.map((word) => word.height * word.visualScale * scale))
  );
  const rowGap = lineVerticalGap(words, options, scale);
  const blockHeight =
    rowHeights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, rows.length - 1) * rowGap;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  const anchorY = options.anchorY ?? options.frameHeight * 0.8;
  let currentY = anchorY - blockHeight / 2;
  const placements: MotionPlacement[] = [];

  rows.forEach((row, rowIndex) => {
    const rowWidth = rowWidths[rowIndex];
    const startX =
      options.align === "left"
        ? anchorX
        : options.align === "right"
          ? anchorX - rowWidth
          : anchorX - rowWidth / 2;
    let currentX = startX;
    const centerY = currentY + rowHeights[rowIndex] / 2;
    row.forEach((word) => {
      const width = word.width * word.visualScale * scale;
      placements.push({
        wordId: word.id,
        x: word.manualPosition?.x ?? currentX + width / 2,
        y: word.manualPosition?.y ?? centerY,
        rotation: 0,
        scale,
      });
      currentX += width + gap * scale;
    });
    currentY += rowHeights[rowIndex] + rowGap;
  });

  return placements;
}

function stepsPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const ordered = visualOrder(words, options.direction);
  const gap = Math.max(
    2,
    Math.max(...ordered.map((word) => word.fontSize * word.visualScale)) *
      (options.wordGapEm ?? 0.2)
  );
  const widths = ordered.map((word) => word.width * word.visualScale * scale);
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) +
    Math.max(0, ordered.length - 1) * gap * scale;
  const step = Math.max(
    ...ordered.map((word) => word.height * word.visualScale * scale)
  ) * 0.9;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  const anchorY = options.anchorY ?? options.frameHeight * 0.8;
  let currentX = anchorX - totalWidth / 2;
  const xPositions: number[] = [];
  const yPositions: number[] = [];

  ordered.forEach((word, index) => {
    xPositions.push(currentX + widths[index] / 2);
    yPositions.push(
      anchorY + (index - (ordered.length - 1) / 2) * step
    );
    currentX += widths[index] + gap * scale;
  });

  return positionedWords(ordered, xPositions, yPositions, scale);
}

function circlePlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const ordered = visualOrder(words, options.direction);
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  const anchorY = options.anchorY ?? options.frameHeight / 2;
  const safeInset = options.safeInsetRatio ?? 0.05;
  const safeWidth = options.frameWidth * (1 - 2 * safeInset);
  const safeHeight = options.frameHeight * (1 - 2 * safeInset);
  const maxWidth = Math.max(
    ...ordered.map((word) => word.width * word.visualScale * scale)
  );
  const maxHeight = Math.max(
    ...ordered.map((word) => word.height * word.visualScale * scale)
  );
  const radiusX = Math.max(0, Math.min(safeWidth * 0.38, (safeWidth - maxWidth) / 2));
  const radiusY = Math.max(0, Math.min(safeHeight * 0.32, (safeHeight - maxHeight) / 2));
  const angleDirection = options.direction === "rtl" ? -1 : 1;
  const xPositions: number[] = [];
  const yPositions: number[] = [];

  ordered.forEach((word, index) => {
    if (ordered.length === 1) {
      xPositions.push(anchorX);
      yPositions.push(anchorY);
      return;
    }
    const angle =
      -Math.PI / 2 +
      angleDirection * ((Math.PI * 2 * index) / ordered.length);
    xPositions.push(anchorX + radiusX * Math.cos(angle));
    yPositions.push(anchorY + radiusY * Math.sin(angle));
  });

  return positionedWords(ordered, xPositions, yPositions, scale);
}

function zigZagPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const rows = lineRows(words, options);
  const gap = wordGap(words, options, scale);
  const rowWidths = rows.map((row) =>
    row.reduce((sum, word) => sum + word.width * word.visualScale * scale, 0) +
    Math.max(0, row.length - 1) * gap
  );
  const rowHeights = rows.map((row) =>
    Math.max(...row.map((word) => word.height * word.visualScale * scale))
  );
  const rowGap = lineVerticalGap(words, options, scale);
  const blockHeight =
    rowHeights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, rows.length - 1) * rowGap;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  let currentY = (options.anchorY ?? options.frameHeight * 0.8) - blockHeight / 2;
  const offset = Math.min(
    gap * 1.5,
    options.frameWidth * 0.035
  );
  const placements: MotionPlacement[] = [];

  rows.forEach((row, rowIndex) => {
    const rowWidth = rowWidths[rowIndex];
    const direction = rowIndex % 2 === 0 ? 1 : -1;
    let currentX = anchorX - rowWidth / 2 + direction * offset;
    const centerY = currentY + rowHeights[rowIndex] / 2;
    row.forEach((word) => {
      const width = word.width * word.visualScale * scale;
      placements.push({
        wordId: word.id,
        x: word.manualPosition?.x ?? currentX + width / 2,
        y: word.manualPosition?.y ?? centerY,
        rotation: 0,
        scale,
      });
      currentX += width + gap;
    });
    currentY += rowHeights[rowIndex] + rowGap;
  });
  return placements;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function scatterPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const rows = lineRows(words, options);
  const random = seededRandom(options.seed);
  const gap = wordGap(words, options, scale) * 1.8;
  const safeInset = options.safeInsetRatio ?? 0.05;
  const safeTop = options.frameHeight * safeInset;
  const safeHeight = options.frameHeight * (1 - 2 * safeInset);
  const anchorOffsetY =
    (options.anchorY ?? options.frameHeight / 2) - options.frameHeight / 2;
  const anchorOffsetX =
    (options.anchorX ?? options.frameWidth / 2) - options.frameWidth / 2;
  const rowPitch = safeHeight / rows.length;
  const placements: MotionPlacement[] = [];

  rows.forEach((row, rowIndex) => {
    const rowWidth = row.reduce(
      (sum, word) => sum + word.width * word.visualScale * scale,
      0
    ) + Math.max(0, row.length - 1) * gap;
    let currentX = (options.frameWidth - rowWidth) / 2;
    const rowCenterY = safeTop + rowPitch * (rowIndex + 0.5) + anchorOffsetY;
    row.forEach((word) => {
      const width = word.width * word.visualScale * scale;
      const height = word.height * word.visualScale * scale;
      const jitterX = (random() - 0.5) * Math.min(gap * 0.3, width * 0.08);
      const jitterY = (random() - 0.5) * Math.min(rowPitch * 0.24, height * 0.7);
      placements.push({
        wordId: word.id,
        x: word.manualPosition?.x ?? currentX + width / 2 + jitterX + anchorOffsetX,
        y: word.manualPosition?.y ?? rowCenterY + jitterY,
        rotation: 0,
        scale,
      });
      currentX += width + gap;
    });
  });
  return placements;
}

function wavePlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const placements = linePlacements(words, options, scale);
  const rows = lineRows(words, options);
  const rankById = new Map<string, { index: number; count: number }>();
  rows.forEach((row) =>
    row.forEach((word, index) =>
      rankById.set(word.id, { index, count: row.length })
    )
  );
  const maxHeight = Math.max(
    ...words.map((word) => word.height * word.visualScale)
  );
  const amplitude = maxHeight * (rows.length === 1 ? 0.75 : 0.07) * scale;
  return placements.map((placement) => {
    const rank = rankById.get(placement.wordId) ?? { index: 0, count: 1 };
    const phase =
      rank.count <= 1
        ? 0
        : (rank.index / (rank.count - 1)) * Math.PI * 2;
    const word = words.find((item) => item.id === placement.wordId);
    return {
      ...placement,
      y:
        word?.manualPosition?.y ??
        placement.y + Math.sin(phase) * amplitude,
    };
  });
}

function arcPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const placements = linePlacements(words, options, scale);
  const rows = lineRows(words, options);
  const rankById = new Map<string, { index: number; count: number }>();
  rows.forEach((row) =>
    row.forEach((word, index) =>
      rankById.set(word.id, { index, count: row.length })
    )
  );
  const maxHeight = Math.max(
    ...words.map((word) => word.height * word.visualScale)
  );
  const amplitude = maxHeight * (rows.length === 1 ? 1.1 : 0.07) * scale;
  return placements.map((placement) => {
    const rank = rankById.get(placement.wordId) ?? { index: 0, count: 1 };
    const progress =
      rank.count <= 1 ? 0.5 : rank.index / (rank.count - 1);
    const word = words.find((item) => item.id === placement.wordId);
    return {
      ...placement,
      y:
        word?.manualPosition?.y ??
        placement.y - Math.sin(Math.PI * progress) * amplitude,
    };
  });
}

function tiltedPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const placements = linePlacements(
    words,
    { ...options, wordGapEm: (options.wordGapEm ?? 0.2) + 0.45 },
    scale
  );
  const rotation = options.direction === "rtl" ? 9 : -9;
  return placements.map((placement) => ({
    ...placement,
    rotation,
  }));
}

function pyramidPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const ordered = [...words];
  const gap = wordGap(words, options, scale);
  const rowGap = lineVerticalGap(words, options, scale);
  const rows: MotionWordMetrics[][] = [];
  let cursor = 0;
  let rowSize = 1;
  while (cursor < ordered.length) {
    const sourceRow = ordered.slice(cursor, cursor + rowSize);
    const row =
      options.direction === "rtl" ? [...sourceRow].reverse() : sourceRow;
    rows.push(row);
    cursor += row.length;
    rowSize += 1;
  }
  const rowHeights = rows.map((row) =>
    Math.max(...row.map((word) => word.height * word.visualScale * scale))
  );
  const rowWidths = rows.map((row) =>
    row.reduce((sum, word) => sum + word.width * word.visualScale * scale, 0) +
    Math.max(0, row.length - 1) * gap
  );
  const blockHeight =
    rowHeights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, rows.length - 1) * rowGap;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  let currentY = (options.anchorY ?? options.frameHeight * 0.8) - blockHeight / 2;
  const placements: MotionPlacement[] = [];
  rows.forEach((row, rowIndex) => {
    const rowWidth = rowWidths[rowIndex];
    let currentX = anchorX - rowWidth / 2;
    const centerY = currentY + rowHeights[rowIndex] / 2;
    row.forEach((word) => {
      const width = word.width * word.visualScale * scale;
      placements.push({
        wordId: word.id,
        x: word.manualPosition?.x ?? currentX + width / 2,
        y: word.manualPosition?.y ?? centerY,
        rotation: 0,
        scale,
      });
      currentX += width + gap;
    });
    currentY += rowHeights[rowIndex] + rowGap;
  });
  return placements;
}

function bigSmallPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const placements = linePlacements(
    words,
    { ...options, wordGapEm: (options.wordGapEm ?? 0.2) + 0.45 },
    scale
  );
  const rankById = new Map(words.map((word, index) => [word.id, index]));
  return placements.map((placement) => {
    const word = words.find((item) => item.id === placement.wordId);
    const index = rankById.get(placement.wordId) ?? 0;
    const baseFontPx = word ? word.fontSize * word.visualScale * scale : 0;
    const floorScale =
      baseFontPx > 0
        ? Math.min(1, minimumReadableFontPx(options.frameHeight) / baseFontPx)
        : 1;
    const relativeScale = index % 3 === 0 ? 1.16 : Math.max(0.88, floorScale);
    return { ...placement, scale: scale * relativeScale };
  });
}

function edgesPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const safeInset = options.safeInsetRatio ?? 0.05;
  const safeTop = options.frameHeight * safeInset;
  const safeBottom = options.frameHeight * (1 - safeInset);
  const anchorOffsetY =
    (options.anchorY ?? options.frameHeight / 2) - options.frameHeight / 2;
  const anchorOffsetX =
    (options.anchorX ?? options.frameWidth / 2) - options.frameWidth / 2;
  const orderedRows = [
    words.slice(0, Math.ceil(words.length / 2)),
    words.slice(Math.ceil(words.length / 2)),
  ].filter((row) => row.length > 0);
  const gap = wordGap(words, options, scale);
  const placements: MotionPlacement[] = [];

  orderedRows.forEach((sourceRow, rowIndex) => {
    const row = options.direction === "rtl" ? [...sourceRow].reverse() : sourceRow;
    const rowWidth = row.reduce(
      (sum, word) => sum + word.width * word.visualScale * scale,
      0
    ) + Math.max(0, row.length - 1) * gap;
    let currentX = (options.frameWidth - rowWidth) / 2 + anchorOffsetX;
    row.forEach((word) => {
      const width = word.width * word.visualScale * scale;
      const height = word.height * word.visualScale * scale;
      const edgeY =
        rowIndex === 0
          ? safeTop + height / 2
          : safeBottom - height / 2;
      placements.push({
        wordId: word.id,
        x: word.manualPosition?.x ?? currentX + width / 2,
        y: word.manualPosition?.y ?? edgeY + anchorOffsetY,
        rotation: 0,
        scale,
      });
      currentX += width + gap;
    });
  });
  return placements;
}

function cascadePlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const gap = Math.max(
    wordGap(words, options, scale),
    Math.max(...words.map((word) => word.fontSize * word.visualScale)) *
      scale *
      Math.max(0, (options.lineHeight ?? 1.1) - 1)
  );
  const widths = words.map((word) => word.width * word.visualScale * scale);
  const heights = words.map((word) => word.height * word.visualScale * scale);
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) +
    Math.max(0, words.length - 1) * gap;
  const totalHeight =
    heights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, words.length - 1) * gap;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  const anchorY = options.anchorY ?? options.frameHeight * 0.8;
  let currentX =
    options.direction === "rtl"
      ? anchorX + totalWidth / 2
      : anchorX - totalWidth / 2;
  let currentY = anchorY - totalHeight / 2;
  return words.map((word, index) => {
    const x =
      currentX +
      (options.direction === "rtl" ? -widths[index] / 2 : widths[index] / 2);
    const y = currentY + heights[index] / 2;
    currentX +=
      options.direction === "rtl"
        ? -(widths[index] + gap)
        : widths[index] + gap;
    currentY += heights[index] + gap;
    return {
      wordId: word.id,
      x: word.manualPosition?.x ?? x,
      y: word.manualPosition?.y ?? y,
      rotation: 0,
      scale,
    };
  });
}

function stackPlacements(
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions,
  scale: number
): MotionPlacement[] {
  const ordered = visualOrder(words, options.direction);
  const maxFontPx = Math.max(
    ...ordered.map((word) => word.fontSize * word.visualScale)
  );
  const gap = Math.max(
    2,
    maxFontPx * (options.wordGapEm ?? 0.2),
    maxFontPx * Math.max(0, (options.lineHeight ?? 1.1) - 1)
  );
  const heights = ordered.map((word) => word.height * word.visualScale * scale);
  const totalHeight =
    heights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, ordered.length - 1) * gap * scale;
  const anchorX = options.anchorX ?? options.frameWidth / 2;
  const anchorY = options.anchorY ?? options.frameHeight * 0.8;
  let currentY = anchorY - totalHeight / 2;
  const xPositions: number[] = [];
  const yPositions: number[] = [];
  ordered.forEach((word, index) => {
    xPositions.push(anchorX);
    yPositions.push(currentY + heights[index] / 2);
    currentY += heights[index] + gap * scale;
  });
  return positionedWords(ordered, xPositions, yPositions, scale);
}

function getWordBounds(
  placement: MotionPlacement,
  word: MotionWordMetrics
): { left: number; top: number; right: number; bottom: number } {
  const width = word.width * word.visualScale * placement.scale;
  const height = word.height * word.visualScale * placement.scale;
  const radians = (placement.rotation * Math.PI) / 180;
  const rotatedWidth =
    Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
  const rotatedHeight =
    Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
  return {
    left: placement.x - rotatedWidth / 2,
    top: placement.y - rotatedHeight / 2,
    right: placement.x + rotatedWidth / 2,
    bottom: placement.y + rotatedHeight / 2,
  };
}

function fitIntoSafeArea(
  placements: readonly MotionPlacement[],
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions
): MotionPlacement[] | null {
  const inset = options.safeInsetRatio ?? 0.05;
  const left = options.frameWidth * inset;
  const right = options.frameWidth - left;
  const top = options.frameHeight * inset;
  const bottom = options.frameHeight - top;
  const bounds = placements.map((placement) => {
    const word = words.find((item) => item.id === placement.wordId);
    return word ? getWordBounds(placement, word) : null;
  });
  if (bounds.some((box) => box === null)) return null;
  const validBounds = bounds as NonNullable<(typeof bounds)[number]>[];
  const minX = Math.min(...validBounds.map((box) => box.left));
  const maxX = Math.max(...validBounds.map((box) => box.right));
  const minY = Math.min(...validBounds.map((box) => box.top));
  const maxY = Math.max(...validBounds.map((box) => box.bottom));
  if (maxX - minX > right - left || maxY - minY > bottom - top) return null;

  if (words.some((word) => word.manualPosition)) {
    if (
      validBounds.some(
        (box) =>
          box.left < left ||
          box.right > right ||
          box.top < top ||
          box.bottom > bottom
      )
    ) {
      return null;
    }
    return [...placements];
  }
  const dx =
    minX < left ? left - minX : maxX > right ? right - maxX : 0;
  const dy =
    minY < top ? top - minY : maxY > bottom ? bottom - maxY : 0;
  return placements.map((placement) => ({
    ...placement,
    x: placement.x + dx,
    y: placement.y + dy,
  }));
}

function hasNoOverlap(
  placements: readonly MotionPlacement[],
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions
): boolean {
  const boxes = placements.map((placement) => {
    const word = words.find((item) => item.id === placement.wordId);
    if (!word) return null;
    const bounds = getWordBounds(placement, word);
    const gap =
      word.fontSize * word.visualScale * placement.scale *
      (options.wordGapEm ?? 0.2);
    return {
      left: bounds.left - gap / 2,
      top: bounds.top - gap / 2,
      right: bounds.right + gap / 2,
      bottom: bounds.bottom + gap / 2,
    };
  });
  if (boxes.some((box) => box === null)) return false;
  const validBoxes = boxes as NonNullable<(typeof boxes)[number]>[];
  for (let left = 0; left < validBoxes.length; left += 1) {
    for (let right = left + 1; right < validBoxes.length; right += 1) {
      const a = validBoxes[left];
      const b = validBoxes[right];
      if (
        a.left < b.right &&
        a.right > b.left &&
        a.top < b.bottom &&
        a.bottom > b.top
      ) {
        return false;
      }
    }
  }
  return true;
}

const layoutRegistry: readonly MotionLayoutDefinition[] = [
  {
    id: "line",
    label: "Line",
    enabled: true,
    marks: [dot(0.7, 1.7), dot(1.7, 1.7), dot(2.7, 1.7)],
    place: linePlacements,
  },
  { id: "zig-zag", label: "Zig-zag", enabled: true, marks: [dot(0.6, 0.8), dot(1.6, 1.8), dot(2.6, 2.8)], place: zigZagPlacements },
  {
    id: "steps",
    label: "Steps",
    enabled: true,
    marks: [dot(0.6, 0.6), dot(1.5, 1.4), dot(2.4, 2.2), dot(3.2, 3)],
    place: stepsPlacements,
  },
  { id: "stack", label: "Stack", enabled: true, marks: [dot(1.4, 0.6, 1.3), dot(1.4, 1.6, 1.3), dot(1.4, 2.6, 1.3)], place: stackPlacements },
  { id: "scatter", label: "Scatter", enabled: true, marks: [dot(0.5, 0.6), dot(2.8, 1), dot(1.5, 2), dot(3.1, 3)], place: scatterPlacements },
  { id: "wave", label: "Wave", enabled: true, marks: [dot(0.5, 1.5), dot(1.5, 0.8), dot(2.5, 2.2), dot(3.3, 1.5)], place: wavePlacements },
  { id: "arc", label: "Arc", enabled: true, marks: [dot(0.6, 2.2), dot(1.5, 1.1), dot(2.4, 1.1), dot(3.3, 2.2)], place: arcPlacements },
  { id: "tilted", label: "Tilted", enabled: true, marks: [dot(0.6, 2.5), dot(1.5, 1.9), dot(2.4, 1.3), dot(3.3, 0.7)], place: tiltedPlacements },
  { id: "pyramid", label: "Pyramid", enabled: true, marks: [dot(1.5, 0.6, 1.3), dot(0.8, 1.7), dot(2.4, 1.7), dot(0.4, 2.8), dot(1.5, 2.8), dot(2.7, 2.8)], place: pyramidPlacements },
  { id: "big-small", label: "Big & small", enabled: true, marks: [dot(0.5, 1.2, 1.2), dot(2.1, 1.6, 0.5), dot(2.9, 1.4, 0.9)], place: bigSmallPlacements },
  { id: "edges", label: "Edges", enabled: true, marks: [dot(0.4, 0.5), dot(3, 0.5), dot(0.4, 3), dot(3, 3)], place: edgesPlacements },
  { id: "cascade", label: "Cascade", enabled: true, marks: [dot(0.6, 0.5), dot(1.4, 1.3), dot(2.2, 2.1), dot(3, 2.9)], place: cascadePlacements },
  {
    id: "circle",
    label: "Circle",
    enabled: true,
    marks: [dot(1.6, 0.3), dot(2.8, 1.1), dot(2.5, 2.7), dot(0.8, 2.6), dot(0.5, 1.1)],
    place: circlePlacements,
  },
  { id: "around-person", label: "Around person", enabled: false, marks: [dot(1.5, 0.2), dot(0.3, 1.2), dot(3.1, 1.2), dot(0.7, 2.7), dot(2.7, 2.7)] },
];

export const MOTION_LAYOUTS = layoutRegistry;
export const DEFAULT_MOTION_LAYOUT: MotionLayoutId = "line";

/**
 * Layouts that break the words into rows of `wordsPerLine` (so "lines per screen" applies).
 * The others (stack, steps, circle, pyramid ...) draw their own fixed shape.
 */
const LINE_AWARE_MOTION_LAYOUTS: ReadonlySet<MotionLayoutId> = new Set<MotionLayoutId>([
  "line",
  "zig-zag",
  "scatter",
  "wave",
  "arc",
]);

export function motionLayoutUsesLines(id: MotionLayoutId): boolean {
  return LINE_AWARE_MOTION_LAYOUTS.has(id);
}
export const DEFAULT_MOTION_PARAMETERS = {
  safeInsetRatio: 0.05,
  wordGapEm: 0.2,
} as const;

export class MotionLayoutCapacityError extends Error {
  constructor() {
    super("Words cannot fit in the video safe area at the minimum readable size.");
    this.name = "MotionLayoutCapacityError";
  }
}

function minimumReadableFontPx(frameHeight: number): number {
  return Math.min(28, Math.max(16, frameHeight * 0.015));
}

function minimumLayoutScale(
  words: readonly MotionWordMetrics[],
  minimumFontPx: number
): number {
  return Math.min(
    1,
    Math.max(
      ...words.map((word) =>
        minimumFontPx / (word.fontSize * word.visualScale)
      )
    )
  );
}

export function getMotionLayout(id: MotionLayoutId): MotionLayoutDefinition {
  const definition = layoutRegistry.find((item) => item.id === id);
  if (!definition) throw new RangeError(`Unknown motion layout "${id}".`);
  return definition;
}

export function computeMotionLayout(
  id: MotionLayoutId,
  words: readonly MotionWordMetrics[],
  options: MotionLayoutOptions
): MotionLayoutResult {
  if (words.length === 0) {
    return {
      placements: [],
      usedStackedFallback: false,
      scale: 1,
      minimumReadableFontPx: minimumReadableFontPx(options.frameHeight),
    };
  }
  if (words.some((word) =>
    !Number.isFinite(word.width) ||
    !Number.isFinite(word.height) ||
    !Number.isFinite(word.fontSize) ||
    !Number.isFinite(word.visualScale) ||
    word.width <= 0 ||
    word.height <= 0 ||
    word.fontSize <= 0 ||
    word.visualScale <= 0
  )) {
    throw new RangeError("Motion layout word measurements must be positive finite values.");
  }
  if (words.some((word, index) => words.findIndex((other) => other.id === word.id) !== index)) {
    throw new RangeError("Motion layout word ids must be unique within a chunk.");
  }

  const definition = getMotionLayout(id);
  if (!definition.place || !supported(definition.place)) {
    throw new RangeError(`Motion layout "${definition.label}" is not available yet.`);
  }
  const minimumFontPx = minimumReadableFontPx(options.frameHeight);
  const minimumScale = minimumLayoutScale(words, minimumFontPx);

  for (let attempt = 0; attempt <= 40; attempt += 1) {
    const scale =
      1 - ((1 - minimumScale) * attempt) / 40;
    const candidate = definition.place(words, options, scale);
    const safeCandidate = fitIntoSafeArea(candidate, words, options);
    if (
      safeCandidate &&
      hasNoOverlap(safeCandidate, words, options)
    ) {
      return {
        placements: safeCandidate,
        usedStackedFallback: false,
        scale,
        minimumReadableFontPx: minimumFontPx,
      };
    }
  }

  for (let attempt = 0; attempt <= 40; attempt += 1) {
    const scale =
      1 - ((1 - minimumScale) * attempt) / 40;
    const candidate = stackPlacements(words, options, scale);
    const safeCandidate = fitIntoSafeArea(candidate, words, options);
    if (
      safeCandidate &&
      hasNoOverlap(safeCandidate, words, options)
    ) {
      return {
        placements: safeCandidate,
        usedStackedFallback: true,
        scale,
        minimumReadableFontPx: minimumFontPx,
      };
    }
  }

  throw new MotionLayoutCapacityError();
}

export function clampMotionAnchorToSafeArea(
  placements: readonly MotionPlacement[],
  words: readonly MotionWordMetrics[],
  frameWidth: number,
  frameHeight: number,
  currentAnchor: { x: number; y: number },
  targetAnchor: { x: number; y: number },
  safeInsetRatio = DEFAULT_MOTION_PARAMETERS.safeInsetRatio
): { x: number; y: number } {
  const boxes = placements.map((placement) => {
    const word = words.find((item) => item.id === placement.wordId);
    return word ? getWordBounds(placement, word) : null;
  });
  if (boxes.length === 0 || boxes.some((box) => box === null)) return targetAnchor;
  const validBoxes = boxes as NonNullable<(typeof boxes)[number]>[];
  const safeLeft = frameWidth * safeInsetRatio;
  const safeRight = frameWidth - safeLeft;
  const safeTop = frameHeight * safeInsetRatio;
  const safeBottom = frameHeight - safeTop;
  const dx = targetAnchor.x - currentAnchor.x;
  const dy = targetAnchor.y - currentAnchor.y;
  const minX = Math.min(...validBoxes.map((box) => box.left));
  const maxX = Math.max(...validBoxes.map((box) => box.right));
  const minY = Math.min(...validBoxes.map((box) => box.top));
  const maxY = Math.max(...validBoxes.map((box) => box.bottom));
  const minDx = safeLeft - minX;
  const maxDx = safeRight - maxX;
  const minDy = safeTop - minY;
  const maxDy = safeBottom - maxY;
  return {
    x: currentAnchor.x + Math.max(minDx, Math.min(maxDx, dx)),
    y: currentAnchor.y + Math.max(minDy, Math.min(maxDy, dy)),
  };
}

export function clampMotionWordToSafeArea(
  placement: MotionPlacement,
  word: MotionWordMetrics,
  frameWidth: number,
  frameHeight: number,
  target: { x: number; y: number },
  safeInsetRatio = DEFAULT_MOTION_PARAMETERS.safeInsetRatio
): { x: number; y: number } {
  const bounds = getWordBounds({ ...placement, ...target }, word);
  const safeLeft = frameWidth * safeInsetRatio;
  const safeRight = frameWidth - safeLeft;
  const safeTop = frameHeight * safeInsetRatio;
  const safeBottom = frameHeight - safeTop;
  const dx =
    bounds.left < safeLeft
      ? safeLeft - bounds.left
      : bounds.right > safeRight
        ? safeRight - bounds.right
        : 0;
  const dy =
    bounds.top < safeTop
      ? safeTop - bounds.top
      : bounds.bottom > safeBottom
        ? safeBottom - bounds.bottom
        : 0;
  return { x: target.x + dx, y: target.y + dy };
}

export function deterministicMotionSeed(source: string): number {
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}