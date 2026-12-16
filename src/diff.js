import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/**
 * Pad a PNG image onto a larger canvas (width x height) if needed.
 * Out-of-bounds pixels are filled with fillRgba so size changes register as diffs.
 *
 * @param {PNG} png
 * @param {number} targetWidth
 * @param {number} targetHeight
 * @param {[number, number, number, number]} fillRgba
 * @returns {Buffer}
 */
function padPngData(png, targetWidth, targetHeight, fillRgba) {
  if (png.width === targetWidth && png.height === targetHeight) {
    return png.data;
  }

  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = fillRgba[0];
    out[i + 1] = fillRgba[1];
    out[i + 2] = fillRgba[2];
    out[i + 3] = fillRgba[3];
  }

  for (let y = 0; y < png.height; y++) {
    const srcStart = y * png.width * 4;
    const srcEnd = srcStart + png.width * 4;
    const dstStart = y * targetWidth * 4;
    png.data.copy(out, dstStart, srcStart, srcEnd);
  }

  return out;
}

/**
 * Merge overlapping or nearby bounding boxes until convergence.
 *
 * @param {Array<{ x: number, y: number, width: number, height: number }>} boxes
 * @param {number} [gap=0] - Extra gap distance within which boxes are merged.
 * @returns {Array<{ x: number, y: number, width: number, height: number }>}
 */
export function mergeBoundingBoxes(boxes, gap = 0) {
  if (boxes.length <= 1) return boxes.map((b) => ({ ...b }));

  const current = boxes.map((b) => ({
    minX: b.x,
    minY: b.y,
    maxX: b.x + b.width - 1,
    maxY: b.y + b.height - 1,
  }));

  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const a = current[i];
        const b = current[j];

        const overlapsX = a.minX <= b.maxX + gap && b.minX <= a.maxX + gap;
        const overlapsY = a.minY <= b.maxY + gap && b.minY <= a.maxY + gap;

        if (overlapsX && overlapsY) {
          a.minX = Math.min(a.minX, b.minX);
          a.minY = Math.min(a.minY, b.minY);
          a.maxX = Math.max(a.maxX, b.maxX);
          a.maxY = Math.max(a.maxY, b.maxY);
          current.splice(j, 1);
          mergedAny = true;
          j--;
        }
      }
    }
  }

  return current
    .map((b) => ({
      x: b.minX,
      y: b.minY,
      width: b.maxX - b.minX + 1,
      height: b.maxY - b.minY + 1,
    }))
    .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

/**
 * Cluster adjacent differing pixels into padded, merged bounding boxes using
 * iterative 8-connected components flood fill.
 *
 * @param {Uint8Array} diffMask - Binary mask (1 = differing pixel, 0 = match) of length width * height.
 * @param {number} width
 * @param {number} height
 * @param {object} [options]
 * @param {number} [options.padding=6] - Padding around each cluster before merging.
 * @param {number} [options.mergeGap=4] - Maximum pixel gap between padded boxes to merge.
 * @returns {Array<{ x: number, y: number, width: number, height: number }>}
 */
export function extractBoundingBoxes(diffMask, width, height, options = {}) {
  const { padding = 6, mergeGap = 4 } = options;
  const total = width * height;
  const visited = new Uint8Array(total);
  const rawBoxes = [];

  // Iterative stack-based flood fill avoids call stack overflow on large screenshots.
  const stack = [];

  for (let startIdx = 0; startIdx < total; startIdx++) {
    if (diffMask[startIdx] !== 1 || visited[startIdx] === 1) continue;

    visited[startIdx] = 1;
    stack.push(startIdx);

    let minX = startIdx % width;
    let maxX = minX;
    let minY = (startIdx / width) | 0;
    let maxY = minY;

    while (stack.length > 0) {
      const idx = stack.pop();
      const x = idx % width;
      const y = (idx / width) | 0;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const xStart = x > 0 ? x - 1 : 0;
      const xEnd = x < width - 1 ? x + 1 : width - 1;
      const yStart = y > 0 ? y - 1 : 0;
      const yEnd = y < height - 1 ? y + 1 : height - 1;

      for (let ny = yStart; ny <= yEnd; ny++) {
        const rowOffset = ny * width;
        for (let nx = xStart; nx <= xEnd; nx++) {
          const nIdx = rowOffset + nx;
          if (diffMask[nIdx] === 1 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            stack.push(nIdx);
          }
        }
      }
    }

    const paddedMinX = Math.max(0, minX - padding);
    const paddedMinY = Math.max(0, minY - padding);
    const paddedMaxX = Math.min(width - 1, maxX + padding);
    const paddedMaxY = Math.min(height - 1, maxY + padding);

    rawBoxes.push({
      x: paddedMinX,
      y: paddedMinY,
      width: paddedMaxX - paddedMinX + 1,
      height: paddedMaxY - paddedMinY + 1,
    });
  }

  return mergeBoundingBoxes(rawBoxes, mergeGap);
}

/**
 * Evaluate whether a visual diff ratio passes the configured threshold.
 *
 * @param {number} diffRatio
 * @param {number} threshold
 * @returns {boolean}
 */
export function isWithinThreshold(diffRatio, threshold) {
  return diffRatio <= threshold;
}

/**
 * Compare baseline vs current PNG, write raw diff PNG, and return diff metrics + bounding boxes.
 *
 * @param {object} params
 * @param {string} params.baselinePath
 * @param {string} params.currentPath
 * @param {string} params.diffPath
 * @param {number} [params.threshold=0.01]
 * @returns {Promise<{
 *   width: number,
 *   height: number,
 *   totalPixels: number,
 *   diffPixels: number,
 *   diffRatio: number,
 *   passed: boolean,
 *   boundingBoxes: Array<{ x: number, y: number, width: number, height: number }>,
 *   diffPath: string
 * }>}
 */
export async function compareImages({ baselinePath, currentPath, diffPath, threshold = 0.01 }) {
  const [baselineBuf, currentBuf] = await Promise.all([
    readFile(baselinePath),
    readFile(currentPath),
  ]);

  const baselinePng = PNG.sync.read(baselineBuf);
  const currentPng = PNG.sync.read(currentBuf);

  const width = Math.max(baselinePng.width, currentPng.width);
  const height = Math.max(baselinePng.height, currentPng.height);
  const totalPixels = width * height;

  const img1 = padPngData(baselinePng, width, height, [0, 0, 0, 255]);
  const img2 = padPngData(currentPng, width, height, [255, 255, 255, 255]);

  const diffPng = new PNG({ width, height });

  const diffPixels = pixelmatch(img1, img2, diffPng.data, width, height, {
    threshold: 0.1,
    diffColor: [255, 0, 0],
    aaColor: [255, 255, 0],
  });

  const diffMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const pos = i * 4;
    if (
      diffPng.data[pos] === 255 &&
      diffPng.data[pos + 1] === 0 &&
      diffPng.data[pos + 2] === 0 &&
      diffPng.data[pos + 3] === 255
    ) {
      diffMask[i] = 1;
    }
  }

  const boundingBoxes = diffPixels > 0 ? extractBoundingBoxes(diffMask, width, height) : [];
  const diffRatio = totalPixels > 0 ? diffPixels / totalPixels : 0;

  await mkdir(path.dirname(diffPath), { recursive: true });
  await writeFile(diffPath, PNG.sync.write(diffPng));

  return {
    width,
    height,
    totalPixels,
    diffPixels,
    diffRatio,
    passed: isWithinThreshold(diffRatio, threshold),
    boundingBoxes,
    diffPath,
  };
}
