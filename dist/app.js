"use strict";

const byId = id => document.getElementById(id);
const chart = byId("chart");
const ctx = chart.getContext("2d");
const timeline = byId("timeline");
const play = byId("play");
const priceLabel = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 });
const historyLength = 30;
const initialAngle = -.42;
let frames = [];
let cursor = 0;
let timer;
let angle = initialAngle;
let zoom = 1;
let dragX;
let importRevision = 0;

function draw() {
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!width || !height) return;
  const density = Math.min(devicePixelRatio || 1, 2);
  chart.width = Math.round(width * density);
  chart.height = Math.round(height * density);
  ctx.setTransform(chart.width / width, 0, 0, chart.height / height, 0, 0);
  const visible = frames.slice(Math.max(0, cursor - historyLength + 1), cursor + 1);
  let low = Infinity, high = -Infinity, largestOrder = 0;
  let closestSteps = Infinity;
  const slices = visible.map((frame, index) => {
    const stacks = new Map();
    for (const [side, orders] of [["bid", frame.bids], ["ask", frame.asks]]) {
      let levelCount = 0;
      let previousPrice;
      for (const { price, size } of orders) {
        if (price !== previousPrice && ++levelCount > 40) break;
        previousPrice = price;
        if (!stacks.has(price)) stacks.set(price, []);
        stacks.get(price).push({ side, size });
        largestOrder = Math.max(largestOrder, size);
      }
    }
    const prices = [...stacks.keys()].sort((a, b) => a - b);
    prices.forEach((price, index) => {
      low = Math.min(low, price);
      high = Math.max(high, price);
      if (index > 0) closestSteps = Math.min(closestSteps, price - prices[index - 1]);
    });
    if (frame.last !== null) {
      low = Math.min(low, frame.last);
      high = Math.max(high, frame.last);
    }
    return { z: (index - visible.length + 1) * .31, stacks, last: frame.last };
  });
  if (low === Infinity) { low = 0; high = 1; }
  const center = low / 2 + high / 2;
  const radius = high / 2 - low / 2;
  const plan = price => radius === 0 ? 0 : (price - center) / radius * 6;
  const scale = Math.min(width / 17, height / 9.5) * zoom;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const depth = (x, z) => -x * sin + (z + 4.5) * cos;
  function project(x, y, z) {
    const d = depth(x, z);
    const perspective = 23 / (23 - d);
    return [
      width / 2 + (x * cos + (z + 4.5) * sin) * scale * perspective,
      height * .50 + (-y * .83 + d * .55) * scale * perspective
    ];
  }

  function path(points, color, fill = false) {
    if (!points.length) return;
    ctx.beginPath();
    points.forEach(([x, y, z], index) => {
      const point = project(x, y, z);
      if (index === 0) ctx.moveTo(...point);
      else ctx.lineTo(...point);
    });
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }

  ctx.lineWidth = 1;
  for (let x = -6; x <= 6; x += 1) path([[x, 0, -9], [x, 0, .28]], "#303842");
  for (let z = 0; z >= -9; z -= 1) path([[-6.25, 0, z], [6.25, 0, z]], "#303842");

  const columns = slices.flatMap(({ z, stacks }) =>
    Array.from(stacks, ([price, orders]) => ({ x: plan(price), z, orders })));
  columns.sort((a, b) => depth(a.x, a.z) - depth(b.x, b.z));
  const largestStack = columns.reduce((largest, { orders }) =>
    Math.max(largest, orders.reduce((total, { size }) => total + size / largestOrder, 0)), 0);
  const halfWidth = Number.isFinite(closestSteps) && radius > 0
    ? Math.min(.24, closestSteps / radius * 2.4) : .24;
  const bidColors = ["#279879", "#155745", "#75efbf"];
  const askColors = ["#bd674d", "#773c32", "#ffab83"];
  for (const { x, z, orders } of columns) {
    const left = x - halfWidth, right = x + halfWidth, back = z - .09, front = z + .09;
    const edge = angle < 0 ? right : left;
    ctx.globalAlpha = .43 + .57 * (1 + z / 9);
    let base = 0;
    for (const { side, size } of orders) {
      const blockHeight = (size / largestOrder) / largestStack * 3.25;
      const top = base + blockHeight;
      const y = top - Math.min(.035, blockHeight * .18);
      const colors = side === "bid" ? bidColors : askColors;
      path([[edge, base, back], [edge, base, front], [edge, y, front], [edge, y, back]], colors[1], true);
      path([[left, base, front], [right, base, front], [right, y, front], [left, y, front]], colors[0], true);
      path([[left, y, back], [right, y, back], [right, y, front], [left, y, front]], colors[2], true);
      base = top;
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  let run = [];
  for (const slice of slices) {
    if (slice.last === null) {
      path(run, "#f0f1f5");
      run = [];
      continue;
    }
    const point = [plan(slice.last), .22, slice.z];
    run.push(point);
    const [x, y] = project(...point);
    ctx.fillStyle = "#f0f1f5";
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  path(run, "#f0f1f5");

  const axisZ = .58;
  const current = slices[slices.length - 1];
  const ticks = [...current.stacks.keys()].sort((a, b) => a - b);
  if (!ticks.length && current.last !== null) ticks.push(current.last);
  if (!ticks.length) return;

  ctx.lineWidth = 1;
  path([[plan(ticks[0]), 0, axisZ], [plan(ticks[ticks.length - 1]), 0, axisZ]], "#687282");
  ctx.font = "12px monospace";
  ctx.fillStyle = "#d1d5de";
  ctx.textAlign = "center";
  const frame = frames[cursor];
  const bestBid = frame.bids[0]?.price;
  const bestAsk = frame.asks[0]?.price;
  const labels = ticks.map(price => {
    const x = plan(price);
    path([[x, 0, axisZ], [x, -.08, axisZ]], "#abb0bf");
    const [screenX, screenY] = project(x, 0, axisZ);
    const label = priceLabel.format(price);
    const half = ctx.measureText(label).width / 2 + 3;
    return { screenX, screenY, label, half, best: price === bestBid || price === bestAsk };
  });
  labels.sort((a, b) => Number(b.best) - Number(a.best) || a.screenX - b.screenX);
  const rows = [[], []];
  for (const { screenX, screenY, label, half } of labels) {
    const left = screenX - half;
    const right = screenX + half;
    if (left < 0 || right > width) continue;
    const row = rows.findIndex(intervals => intervals.every(([start, end]) => right < start || left > end));
    if (row < 0) continue;
    rows[row].push([left, right]);
    ctx.fillText(label, screenX, screenY + 15 + row * 14);
  }
}

function show() {
  const frame = frames[cursor];
  const bid = frame.bids[0]?.price;
  const ask = frame.asks[0]?.price;
  const display = value => value == null ? "—" : priceLabel.format(value);
  byId("bid").textContent = display(bid);
  byId("ask").textContent = display(ask);
  byId("spread").textContent = display(bid === undefined || ask === undefined ? null : ask - bid);
  byId("last").textContent = display(frame.last);
  timeline.value = cursor;
  const position = (cursor + 1) + " / " + frames.length;
  byId("position").textContent = position;
  timeline.setAttribute("aria-valuetext", frame.timestamp === null ? position : new Date(frame.timestamp).toISOString());
  draw();
}

function stop() {
  clearInterval(timer);
  timer = undefined;
  play.textContent = "Play";
}

function start() {
  stop();
  if (frames.length < 2) return;
  if (cursor === frames.length - 1) {
    cursor = 0;
    show();
  }
  play.textContent = "Pause";
  timer = setInterval(() => {
    cursor++;
    show();
    if (cursor === frames.length - 1) stop();
  }, 1000 / Number(byId("speed").value));
}

function load(records, label, position = 0) {
  stop();
  frames = records;
  cursor = position;
  timeline.max = frames.length - 1;
  timeline.disabled = play.disabled = frames.length < 2;
  byId("source").textContent = label;
  show();
}

function setStatus(message, error = false) {
  byId("status").textContent = message;
  byId("status").classList.toggle("error", error);
}

play.addEventListener("click", () => timer ? stop() : start());
byId("speed").addEventListener("change", () => { if (timer) start(); });
timeline.addEventListener("input", () => {
  cursor = Number(timeline.value);
  if (cursor === frames.length - 1) stop();
  show();
});
byId("file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const revision = ++importRevision;
  try {
    const content = await file.text();
    if (revision !== importRevision) return;
    const records = SnapshotData.parse(content, file.name);
    load(records, file.name);
    setStatus("Loaded " + records.length + " snapshots. Replay advances one snapshot per second at 1×.");
  } catch (error) {
    if (revision === importRevision) setStatus("Import failed. " + error.message, true);
  }
});
byId("sample").addEventListener("click", () => {
  importRevision++;
  load(SnapshotData.sample(), "Synthetic session", historyLength - 1);
  setStatus("Sample data loaded. Choose Import snapshots to replay your own data.");
});
byId("reset").addEventListener("click", () => {
  angle = initialAngle;
  zoom = 1;
  draw();
});
chart.addEventListener("pointerdown", event => {
  chart.setPointerCapture(event.pointerId);
  dragX = event.clientX;
});
chart.addEventListener("pointermove", event => {
  if (dragX === undefined) return;
  angle = Math.max(-1.1, Math.min(1.1, angle + (event.clientX - dragX) * .008));
  dragX = event.clientX;
  draw();
});
chart.addEventListener("lostpointercapture", () => { dragX = undefined; });
chart.addEventListener("wheel", event => {
  event.preventDefault();
  zoom = Math.max(.5, Math.min(2, zoom * Math.exp(-event.deltaY * .001)));
  draw();
}, { passive: false });
load(SnapshotData.sample(), "Synthetic session", historyLength - 1);
new ResizeObserver(draw).observe(chart);
