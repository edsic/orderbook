const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function runApp() {
  const elements = new Map();
  const blocks = [];
  const labels = [];
  let points;
  const canvas = {
    beginPath() { points = []; },
    moveTo(x, y) { points.push([x, y]); },
    lineTo(x, y) { points.push([x, y]); },
    fill() {
      if (this.fillStyle === "#279879") blocks.push(points);
    },
    fillText(label) { labels.push(label); },
    measureText(label) { return { width: label.length * 7 }; },
    closePath() {},
    stroke() {},
    setTransform() {},
    fillRect() {}
  };
  const context = vm.createContext({
    devicePixelRatio: 1,
    clearInterval,
    ResizeObserver: class { observe() {} },
    document: {
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, {
            clientWidth: 1200, clientHeight: 600,
            getContext: () => canvas,
            addEventListener() {},
            setAttribute() {}
          });
        }
        return elements.get(id);
      }
    }
  });
  for (const name of ["data.js", "app.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "dist", name), "utf8"), context);
  }
  return { run: code => vm.runInContext(code, context), blocks, labels };
}

test("orders at the same price render as separate, vertically stacked blocks", () => {
  const { run, blocks, labels } = runApp();
  blocks.length = labels.length = 0;
  run(`load(SnapshotData.parse(
    "timestamp,side,price,size\\n0,bid,100,2\\n0,bid,100,6\\n0,ask,100.01,4",
    "orders.csv"
  ), "Test orders")`);

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0][0][0], blocks[1][0][0]);
  assert.ok(blocks[1][0][1] < blocks[0][3][1]);
  assert.ok(blocks[1][0][1] - blocks[1][3][1] > blocks[0][0][1] - blocks[0][3][1]);
  assert.deepEqual(labels, ["100", "100.01"]);
});

test("the visible price limit retains every order at an included price", () => {
  const { run, blocks } = runApp();
  blocks.length = 0;
  run(`load(SnapshotData.parse(JSON.stringify([{
    bids: [...Array.from({ length: 42 }, () => [100, 1]),
      ...Array.from({ length: 40 }, (_, index) => [99 - index, 1])],
    asks: [[101, 1]]
  }]), "orders.json"), "Test orders")`);
  assert.equal(blocks.length, 42 + 39);
});

test("the demo is reproducible and maintains valid two-sided books on the tick grid", () => {
  const { run } = runApp();
  const serialized = run("JSON.stringify(SnapshotData.sample())");
  assert.equal(run("JSON.stringify(SnapshotData.sample())"), serialized);
  const frames = JSON.parse(serialized);
  const spreads = new Set();
  const lastPrices = new Set();
  let hasSharedPrice = false;
  frames.forEach(({ bids, asks, last, timestamp }, index) => {
    assert.ok(bids[0].price < asks[0].price);
    spreads.add(Math.round((asks[0].price - bids[0].price) * 100));
    lastPrices.add(last);
    if (index > 0) assert.equal(timestamp - frames[index - 1].timestamp, 1000);
    for (const orders of [bids, asks]) {
      orders.forEach(({ price, size }, orderIndex) => {
        assert.ok(Number.isInteger(size) && size > 0);
        assert.equal(Number(price.toFixed(2)), price);
        if (orderIndex === 0) return;
        const previous = orders[orderIndex - 1].price;
        assert.ok(orders === bids ? previous >= price : previous <= price);
        hasSharedPrice ||= previous === price;
      });
    }
  });
  assert.equal(frames.length, 300);
  assert.ok(hasSharedPrice);
  assert.ok(spreads.size > 1);
  assert.ok(lastPrices.size > 1);
});
