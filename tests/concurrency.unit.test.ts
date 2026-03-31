import assert from "node:assert/strict";
import test from "node:test";
import { runPool } from "../src/download/concurrency.js";

test("runPool runs all items with bounded concurrency", async () => {
  const items = [1, 2, 3, 4, 5];
  let active = 0;
  let peak = 0;
  const done: number[] = [];

  await runPool(items, 2, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    done.push(n);
    active -= 1;
  });

  assert.equal(peak, 2);
  assert.equal(done.length, 5);
  assert.ok(done.every((n) => items.includes(n)));
});
