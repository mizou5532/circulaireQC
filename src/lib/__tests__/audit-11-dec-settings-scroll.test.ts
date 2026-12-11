import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepScrollTop } from "../keep-scroll";

describe("C4 : la fenêtre Réglages reste en place", () => {
  it("remet la position tout de suite et aux images suivantes", () => {
    const queue: Array<() => void> = [];
    const el = { scrollTop: 0 };
    keepScrollTop(el, 420, 2, (cb) => queue.push(cb), () => {});
    assert.equal(el.scrollTop, 420);
    el.scrollTop = 0; // le thème s'applique et la page saute
    queue.shift()!();
    assert.equal(el.scrollTop, 420);
    el.scrollTop = 10;
    queue.shift()!();
    assert.equal(el.scrollTop, 420);
    assert.equal(queue.length, 0);
  });

  it("s'arrête si la fenêtre se ferme", () => {
    const cancelled: number[] = [];
    const el = { scrollTop: 0 };
    const stop = keepScrollTop(el, 50, 2, () => 7, (id) => cancelled.push(id));
    stop();
    assert.deepEqual(cancelled, [7]);
  });
});
