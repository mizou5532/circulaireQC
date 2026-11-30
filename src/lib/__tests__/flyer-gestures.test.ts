import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampPanOffset,
  classifyWheelGesture,
  computePinchGeometry,
  computePinchTransform,
  computeWheelZoomFactor,
  normalizeWheelDelta,
  shouldCaptureWheelPan,
} from "../flyer-gestures";

describe("flyer-gestures (pinch-only zoom & smooth trackpad/touch pan)", () => {
  it("classifies regular trackpad scroll as pan and ONLY ctrl/meta pinch as zoom", () => {
    assert.equal(
      classifyWheelGesture({ ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -40 }),
      "pan"
    );
    assert.equal(
      classifyWheelGesture({ ctrlKey: false, metaKey: false, deltaX: 24, deltaY: 18 }),
      "pan"
    );
    assert.equal(
      classifyWheelGesture({ ctrlKey: true, metaKey: false, deltaX: 0, deltaY: -8 }),
      "pinch_zoom"
    );
    assert.equal(
      classifyWheelGesture({ ctrlKey: false, metaKey: true, deltaX: 0, deltaY: 12 }),
      "pinch_zoom"
    );
  });

  it("normalizes wheel deltas across pixel, line, and page modes", () => {
    assert.equal(normalizeWheelDelta(30, 0), 30);
    assert.equal(normalizeWheelDelta(3, 1), 84);
    assert.equal(normalizeWheelDelta(1, 2), 400);
  });

  it("computes smooth multiplicative zoom factor on pinch without extreme jumps", () => {
    const pinchIn = computeWheelZoomFactor(-8, 0);
    const pinchOut = computeWheelZoomFactor(8, 0);
    assert.ok(pinchIn > 1.03 && pinchIn < 1.1, `expected gentle pinchIn, got ${pinchIn}`);
    assert.ok(pinchOut < 0.97 && pinchOut > 0.9, `expected gentle pinchOut, got ${pinchOut}`);

    const wheelNotchIn = computeWheelZoomFactor(-100, 0);
    assert.ok(
      wheelNotchIn > 1.2 && wheelNotchIn < 1.45,
      `expected controlled Ctrl+wheel step, got ${wheelNotchIn}`
    );
  });

  it("passes vertical scroll to page at 100% non-fullscreen, captures when zoomed/fullscreen/horizontal", () => {
    assert.equal(
      shouldCaptureWheelPan({
        isFullscreen: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        deltaX: 0,
        deltaY: 45,
      }),
      false
    );
    assert.equal(
      shouldCaptureWheelPan({
        isFullscreen: false,
        zoom: 1.5,
        pan: { x: 0, y: 0 },
        deltaX: 0,
        deltaY: 45,
      }),
      true
    );
    assert.equal(
      shouldCaptureWheelPan({
        isFullscreen: true,
        zoom: 1,
        pan: { x: 0, y: 0 },
        deltaX: 0,
        deltaY: 45,
      }),
      true
    );
    assert.equal(
      shouldCaptureWheelPan({
        isFullscreen: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        deltaX: 12,
        deltaY: 0,
      }),
      true
    );
  });

  it("computes exact 2-finger pinch geometry and simultaneous zoom + pan transform", () => {
    const g = computePinchGeometry({ x: 100, y: 200 }, { x: 200, y: 200 });
    assert.equal(g.distance, 100);
    assert.equal(g.midX, 150);
    assert.equal(g.midY, 200);

    // Pure 2x pinch centered at viewport center -> zoom doubles, pan stays 0
    const centered = computePinchTransform({
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      startMid: { x: 400, y: 300 },
      currentMid: { x: 400, y: 300 },
      startDistance: 100,
      currentDistance: 200,
      viewportCenter: { x: 400, y: 300 },
      minZoom: 0.55,
      maxZoom: 3.2,
    });
    assert.equal(centered.zoom, 2);
    assert.equal(centered.pan.x, 0);
    assert.equal(centered.pan.y, 0);

    // Pure 2-finger pan without changing distance -> zoom stays 1.5, pan shifts 1:1
    const twoFingerPan = computePinchTransform({
      startZoom: 1.5,
      startPan: { x: 10, y: -20 },
      startMid: { x: 300, y: 300 },
      currentMid: { x: 345, y: 270 },
      startDistance: 120,
      currentDistance: 120,
      viewportCenter: { x: 400, y: 300 },
      minZoom: 0.55,
      maxZoom: 3.2,
    });
    assert.equal(twoFingerPan.zoom, 1.5);
    assert.equal(twoFingerPan.pan.x, 55);
    assert.equal(twoFingerPan.pan.y, -50);

    // Clamps to maxZoom
    const clampedZoom = computePinchTransform({
      startZoom: 2,
      startPan: { x: 0, y: 0 },
      startMid: { x: 400, y: 300 },
      currentMid: { x: 400, y: 300 },
      startDistance: 50,
      currentDistance: 250,
      viewportCenter: { x: 400, y: 300 },
      minZoom: 0.55,
      maxZoom: 3.2,
    });
    assert.equal(clampedZoom.zoom, 3.2);
  });

  it("clamps pan offset so the circular page cannot get lost off-screen", () => {
    const clamped = clampPanOffset({ x: 9999, y: -9999 }, 1400, 1800, 900, 700);
    assert.ok(clamped.x > 300 && clamped.x < 900, `expected bounded x, got ${clamped.x}`);
    assert.ok(clamped.y < -400 && clamped.y > -1000, `expected bounded y, got ${clamped.y}`);
  });
});
