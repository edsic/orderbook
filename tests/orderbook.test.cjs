const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function runApp(scripts) {
  const elements = new Map();
  const blocks = [];
  const labels = [];
  const trades = [];
  const callbacks = new Map();
  let nextCallback = 0;
  let points;
  const canvas = {
    beginPath() { points = []; },
    moveTo(x, y) { points.push([x, y]); },
    lineTo(x, y) { points.push([x, y]); },
    fill() {
      if (this.fillStyle === "#279879" && this.globalAlpha > .13) blocks.push(points);
      if (["#9fdb59", "#e15472"].includes(this.fillStyle)) trades.push(points);
    },
    fillText(label) { labels.push(label); },
    measureText(label) { return { width: label.length * 7 }; },
    closePath() {},
    stroke() {},
    setTransform() {},
    fillRect() {},
    clearRect() {}
  };
  const context = vm.createContext({
    devicePixelRatio: 1,
    performance, atob, Blob, Response, DecompressionStream,
    window: {},
    requestAnimationFrame(callback) {
      callbacks.set(++nextCallback, callback);
      return nextCallback;
    },
    cancelAnimationFrame(id) { callbacks.delete(id); },
    ResizeObserver: class { observe() {} },
    document: {
      addEventListener() {},
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, {
            clientWidth: 1200, clientHeight: 600, value: id === "speed" ? "1" : "",
            classList: { toggle() {} },
            getContext: () => canvas,
            addEventListener() {},
            setAttribute() {}
          });
        }
        return elements.get(id);
      }
    }
  });
  const sources = scripts ?? ["history.js", "data.js", "app.js"].map(name =>
    fs.readFileSync(path.join(__dirname, "..", "dist", name), "utf8"));
  for (const script of sources) vm.runInContext(script, context);
  function tick(now) {
    const queued = [...callbacks.values()];
    callbacks.clear();
    queued.forEach(callback => callback(now));
  }
  return { run: code => vm.runInContext(code, context), blocks, labels, trades, elements, tick };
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
  assert.deepEqual(labels, ["100", "100.01", "00:00:00"]);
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

test("the historical source loads offline, seeks and plays on the source market clock", async () => {
  const { run, elements, labels, tick } = runApp();
  labels.length = 0;
  await run('window.OrderBook3D.setSource("real")');
  assert.equal(run("frames.length"), 12467);
  assert.equal(run("frames[cursor].tickSize"), .2);
  assert.ok(run("frames.some(frame => frame.trades.length)"));
  assert.match(elements.get("position").textContent, /^\d\d:\d\d:\d\d$/);
  assert.ok(labels.includes(elements.get("position").textContent));
  run("window.OrderBook3D.seek(50); window.OrderBook3D.setSpeed(2); togglePlayback()");
  tick(0);
  tick(500);
  assert.equal(run("cursor"), 51);
  run("window.OrderBook3D.pause()");
  tick(1000);
  assert.equal(run("cursor"), 51);
});

test("live snapshots validate before append and render active trade blocks", async () => {
  const { run, trades, elements } = runApp();
  trades.length = 0;
  await run("window.OrderBook3D.useExternalFeed()");
  const push = 'window.OrderBook3D.pushSnapshot({ bids: [[100, 1]], asks: [[101, 1]], mid: 100.5, ' +
    'trades: [{price: 101, size: 4, side: "buy"}] })';
  run(push);
  assert.equal(elements.get("last").textContent, "100.5");
  assert.equal(trades.length, 1);
  assert.throws(() => run(push.replace('"buy"', '"bid"')), /Trade side/);
  assert.equal(run("frames.length"), 1);
  run(push);
  assert.equal(run("cursor"), 1);
  run("window.OrderBook3D.seek(0)");
  run(push);
  assert.equal(run("cursor"), 0);
});

test("small price moves stay inside the camera dead zone and larger moves follow", async () => {
  const { run } = runApp();
  await run("window.OrderBook3D.useExternalFeed()");
  const push = price => run(`window.OrderBook3D.pushSnapshot({mid: ${price}, bids: [[99, 1]], asks: [[101, 1]]})`);
  push(100);
  push(100.1);
  assert.equal(run("cameraPrice"), 100);
  push(101);
  assert.ok(run("cameraPrice") > 100 && run("cameraPrice") < 101);
  run("settings.follow = false");
  const before = run("cameraPrice");
  push(102);
  assert.equal(run("cameraPrice"), before);
});

test("standalone HTML contains the styles, license, and working offline replay", async () => {
  const buildStandalone = require("../tools/build-standalone.cjs");
  const html = buildStandalone();
  assert.match(html, /<style>/);
  assert.match(html, /MIT License/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  assert.equal(scripts.length, 3);
  const { run } = runApp(scripts);
  await run('window.OrderBook3D.setSource("real")');
  assert.equal(run("frames.length"), 12467);
});

test("the depth axis places recorded UTC times on historical slices and skips untimed frames", () => {
  const { run, labels } = runApp();
  labels.length = 0;
  run(`load(SnapshotData.parse(JSON.stringify(Array.from({ length: 30 }, (_, index) => ({
    timestamp: index === 0 ? "2025-01-02T09:20:00+01:00" :
      index === 29 ? "2025-01-02T09:25:00.123+01:00" : null,
    bids: [[100, 2]], asks: [[101, 3]]
  }))), "frames.json"), "Imported replay", 29)`);
  assert.deepEqual(labels.filter(label => label.includes(":")), ["08:25:00.123", "08:20:00"]);
});

test("the latest timestamp fits on the depth axis at phone width", () => {
  const { run, labels, elements } = runApp();
  elements.get("chart").clientWidth = 320;
  elements.get("chart").clientHeight = 340;
  labels.length = 0;
  run("draw()");
  assert.ok(labels.includes("14:30:29"));
});
