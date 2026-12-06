"use strict";

const byId = id => document.getElementById(id);
const chart = byId("chart");
const ctx = chart.getContext("2d");
const timeline = byId("timeline");
const play = byId("play");
const priceLabel = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 });
let historyLength = 30;
const settings = { scroll: "smooth", follow: true, glow: true, reflection: true };
const liveLimit = 3600;
const initialAngle = -.42;
let frames = [];
let cursor = 0;
let playing = false;
let angle = initialAngle;
let zoom = 1;
const pointers = new Map();
let source = "sim";
let imported;
let historical;
let cameraPrice = 0;
let priceRadius = 1;
let lastFrameTime;
let animation;
let quality = 1;
let slowFrames = 0;
let importRevision = 0;

function midpoint(frame) {
  const bid = frame.bids[0]?.price;
  const ask = frame.asks[0]?.price;
  return frame.mid ?? (bid != null && ask != null ? bid / 2 + ask / 2 : frame.last ?? bid ?? ask);
}

function resetCamera(frame) {
  cameraPrice = midpoint(frame) ?? 0;
  let width = 0;
  for (const orders of [frame.bids, frame.asks]) {
    for (const { price } of orders) width = Math.max(width, Math.abs(price - cameraPrice));
  }
  priceRadius = Math.max(width * 1.7, (frame.tickSize ?? 0) * 8) || Math.abs(cameraPrice) * .01 || 1;
}

function snapshotTime(frame) {
  const milliseconds = frame.marketSecond == null ? frame.timestamp : frame.marketSecond * 1000;
  if (milliseconds == null) return "";
  const clock = new Date(milliseconds).toISOString();
  return clock.endsWith(".000Z") ? clock.slice(11, 19) : clock.slice(11, 23);
}

function draw(scrollOffset = 0) {
  if (!frames.length) return;
  const started = performance.now();
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!width || !height) return;
  const density = Math.min(devicePixelRatio || 1, 2) * quality;
  const pixelsWide = Math.max(1, Math.round(width * density));
  const pixelsHigh = Math.max(1, Math.round(height * density));
  if (chart.width !== pixelsWide || chart.height !== pixelsHigh) {
    chart.width = pixelsWide;
    chart.height = pixelsHigh;
  }
  ctx.setTransform(chart.width / width, 0, 0, chart.height / height, 0, 0);
  const visible = frames.slice(Math.max(0, cursor - historyLength + 1), cursor + 1);
  ctx.clearRect(0, 0, width, height);
  const spacing = 9 / Math.max(1, historyLength - 1);
  let largestOrder = 0;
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
      if (index > 0) closestSteps = Math.min(closestSteps, price - prices[index - 1]);
    });
    return {
      z: (index - visible.length + 1 - scrollOffset) * spacing,
      stacks, last: frame.last, mid: midpoint(frame), trades: frame.trades ?? []
    };
  });
  const plan = price => (price - cameraPrice) / priceRadius * 6;
  const frame = frames[cursor];
  const current = slices[slices.length - 1];
  const ticks = [...current.stacks.keys()].filter(price => Math.abs(plan(price)) <= 7).sort((a, b) => a - b);
  if (!ticks.length && current.last !== null && Math.abs(plan(current.last)) <= 7) ticks.push(current.last);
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
  for (const price of ticks) {
    const x = plan(price);
    path([[x, 0, -9], [x, 0, .58]], "#303842");
  }
  for (let z = -scrollOffset * spacing; z >= -9; z -= spacing * Math.ceil(historyLength / 12)) path([[-6.25, 0, z], [6.25, 0, z]], "#303842");

  const columns = slices.flatMap(({ z, stacks }) =>
    Array.from(stacks, ([price, orders]) => ({ x: plan(price), z, orders }))).filter(({ x }) => Math.abs(x) <= 7);
  columns.sort((a, b) => depth(a.x, a.z) - depth(b.x, b.z));
  const largestStack = columns.reduce((largest, { orders }) =>
    Math.max(largest, orders.reduce((total, { size }) => total + size / largestOrder, 0)), 0);
  const halfWidth = Number.isFinite(closestSteps)
    ? Math.min(.24, closestSteps / priceRadius * 2.4) : .24;
  const bidColors = ["#279879", "#155745", "#75efbf"];
  const askColors = ["#bd674d", "#773c32", "#ffab83"];
  function block(x, z, base, top, halfX, halfZ, colors, reflected = false) {
    const left = x - halfX, right = x + halfX, back = z - halfZ, front = z + halfZ;
    const edge = angle < 0 ? right : left;
    if (reflected) {
      path([[left, -base, front], [right, -base, front], [right, -top, front], [left, -top, front]], colors[0], true);
      return;
    }
    path([[edge, base, back], [edge, base, front], [edge, top, front], [edge, top, back]], colors[1], true);
    path([[left, base, front], [right, base, front], [right, top, front], [left, top, front]], colors[0], true);
    path([[left, top, back], [right, top, back], [right, top, front], [left, top, front]], colors[2], true);
  }

  function drawOrders(reflected) {
    for (const { x, z, orders } of columns) {
      const age = Math.min(1, Math.max(0, -z / 9));
      ctx.globalAlpha = (1 - .62 * age) * (reflected ? .13 : 1);
      let base = 0;
      for (const { side, size } of orders) {
        const blockHeight = (size / largestOrder) / largestStack * 3.25;
        const top = base + blockHeight;
        const y = top - Math.min(.035, blockHeight * .18);
        const colors = side === "bid" ? bidColors : askColors;
        block(x, z, base, y, halfWidth, spacing * .29, colors, reflected);
        base = top;
      }
    }
  }

  if (settings.reflection && quality > .66) drawOrders(true);
  drawOrders(false);

  const buyColors = ["#9fdb59", "#436828", "#dafca4"];
  const sellColors = ["#e15472", "#842c4c", "#ff9fb4"];
  let maxTrade = 0;
  for (const slice of slices) {
    for (const trade of slice.trades) maxTrade = Math.max(maxTrade, trade.size);
  }
  for (const slice of slices) {
    let base = 0;
    ctx.globalAlpha = 1 - .62 * Math.min(1, Math.max(0, -slice.z / 9));
    for (const trade of slice.trades) {
      const x = plan(slice.mid ?? trade.price);
      if (Math.abs(x) > 7) continue;
      const edge = .33 * Math.cbrt(trade.size / maxTrade);
      const colors = trade.side === "buy" ? buyColors : sellColors;
      if (slice === current && settings.glow && quality >= .9) {
        ctx.shadowColor = colors[0];
        ctx.shadowBlur = 9;
      }
      block(x, slice.z, base, base + edge, edge / 2, Math.min(edge / 2, spacing * .4), colors);
      ctx.shadowBlur = 0;
      base += edge + .045;
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  let run = [];
  for (const slice of slices) {
    if (slice.last === null || Math.abs(plan(slice.last)) > 7) {
      path(run, "#f0f1f5");
      run = [];
      continue;
    }
    const point = [plan(slice.last), .22, slice.z];
    run.push(point);
  }
  path(run, "#f0f1f5");
  if (current.last !== null && Math.abs(plan(current.last)) <= 7) {
    const [x, y] = project(plan(current.last), .22, current.z);
    if (settings.glow && quality >= .9) {
      ctx.shadowColor = "#e9faff";
      ctx.shadowBlur = 16;
    }
    ctx.fillStyle = "#f0f1f5";
    ctx.fillRect(x - 3, y - 3, 6, 6);
    ctx.shadowBlur = 0;
  }
  const axisZ = .58;
  ctx.lineWidth = 1;
  if (ticks.length) path([[plan(ticks[0]), 0, axisZ], [plan(ticks[ticks.length - 1]), 0, axisZ]], "#687282");
  ctx.font = "12px monospace";
  ctx.fillStyle = "#d1d5de";
  ctx.textAlign = "center";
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
  const labelBounds = [];
  for (const { screenX, screenY, label, half } of labels) {
    const left = screenX - half;
    const right = screenX + half;
    if (left < 0 || right > width) continue;
    const row = rows.findIndex(intervals => intervals.every(([start, end]) => right < start || left > end));
    if (row < 0) continue;
    rows[row].push([left, right]);
    const baseline = screenY + 15 + row * 14;
    ctx.fillText(label, screenX, baseline);
    labelBounds.push({ left, right, top: baseline - 12, bottom: baseline + 3 });
  }
  const side = angle <= 0 ? -1 : 1;
  const timeAxisX = side * 6.25;
  const oldestZ = slices[0].z;
  path([[timeAxisX, 0, oldestZ], [timeAxisX, 0, current.z]], "#687282");
  ctx.font = "11px monospace";
  ctx.textAlign = "left";
  for (let index = slices.length - 1; index >= 0; index--) {
    const label = snapshotTime(visible[index]);
    if (!label) continue;

    const { z } = slices[index];
    const tickX = timeAxisX + side * .15;
    path([[timeAxisX, 0, z], [tickX, 0, z]], "#8996a6");
    const [x, y] = project(tickX, 0, z);
    if (x < 0 || x > width) continue;
    const textWidth = ctx.measureText(label).width;
    const anchor = side === 1 ? x + 4 : x - 4 - textWidth;
    const textX = Math.max(4, Math.min(width - textWidth - 4, anchor));
    const baseline = y + 4;
    const bounds = { left: textX - 2, right: textX + textWidth + 2, top: baseline - 11, bottom: baseline + 4 };
    if (bounds.top < 0 || bounds.bottom > height || labelBounds.some(other =>
      bounds.left < other.right && bounds.right > other.left &&
      bounds.top < other.bottom && bounds.bottom > other.top)) continue;

    ctx.fillText(label, textX, baseline);
    labelBounds.push(bounds);
  }
  const elapsed = performance.now() - started;
  slowFrames = elapsed > 30 ? slowFrames + 1 : 0;
  if (slowFrames >= 5) {
    quality = Math.max(.6, quality - .2);
    slowFrames = 0;
  }
  const stats = byId("performance");
  if (!stats.hidden) stats.textContent = elapsed.toFixed(1) + " ms/draw · " + Math.round(quality * 100) + "% resolution";
}

function followPrice(amount) {
  if (!settings.follow) return false;
  const shift = (midpoint(frames[cursor]) ?? cameraPrice) - cameraPrice;
  const deadZone = priceRadius * .22;
  const beyondZone = Math.abs(shift) - deadZone;
  if (beyondZone <= priceRadius * .002) return false;
  cameraPrice += Math.abs(shift) > priceRadius ? shift : beyondZone * Math.sign(shift) * amount;
  return true;
}

function show() {
  const frame = frames[cursor];
  followPrice(playing ? .15 : .35);
  const bid = frame.bids[0]?.price;
  const ask = frame.asks[0]?.price;
  const display = value => value == null ? "—" : priceLabel.format(value);
  byId("bid").textContent = display(bid);
  byId("ask").textContent = display(ask);
  byId("spread").textContent = display(bid === undefined || ask === undefined ? null : ask - bid);
  byId("last").textContent = display(frame.last);
  timeline.value = cursor;
  const marketClock = frame.marketSecond == null ? "" : snapshotTime(frame);
  const position = marketClock || (cursor + 1) + " / " + frames.length;
  byId("position").textContent = position;
  timeline.setAttribute("aria-valuetext", frame.timestamp === null ? position : new Date(frame.timestamp).toISOString());
  draw();
}

function stop() {
  if (animation !== undefined) cancelAnimationFrame(animation);
  animation = undefined;
  playing = false;
  play.textContent = "Play";
}

function playback(now) {
  if (!playing) return;
  lastFrameTime ??= now;
  const interval = 1000 / Number(byId("speed").value);
  const steps = Math.floor((now - lastFrameTime) / interval);
  if (steps > 0) {
    cursor = Math.min(cursor + steps, frames.length - 1);
    lastFrameTime += steps * interval;
    show();
    if (cursor === frames.length - 1) {
      stop();
      return;
    }
  } else {
    const moved = followPrice(.12);
    if (settings.scroll === "smooth" || moved) {
      draw(settings.scroll === "smooth" ? (now - lastFrameTime) / interval : 0);
    }
  }
  animation = requestAnimationFrame(playback);
}

function togglePlayback() {
  if (playing) {
    stop();
    draw();
    return;
  }
  if (frames.length < 2) return;
  if (cursor === frames.length - 1) seek(0);
  playing = true;
  lastFrameTime = undefined;
  play.textContent = "Pause";
  animation = requestAnimationFrame(playback);
}

function seek(position) {
  if (!frames.length || !Number.isFinite(position)) return;
  cursor = Math.min(frames.length - 1, Math.max(0, Math.floor(position)));
  if (cursor === frames.length - 1) stop();
  lastFrameTime = undefined;
  if (settings.follow) cameraPrice = midpoint(frames[cursor]) ?? cameraPrice;
  show();
}

function syncTransport() {
  timeline.max = Math.max(0, frames.length - 1);
  timeline.disabled = play.disabled = frames.length < 2;
}

function load(records, label, position = 0) {
  stop();
  frames = records;
  cursor = position;
  quality = 1;
  slowFrames = 0;
  syncTransport();
  byId("source").textContent = label;
  if (records.length) {
    resetCamera(records[position]);
    show();
  } else {
    for (const id of ["bid", "ask", "spread", "last", "position"]) byId(id).textContent = "—";
    timeline.value = 0;
    ctx.clearRect(0, 0, chart.clientWidth, chart.clientHeight);
  }
}

function setStatus(message, error = false) {
  byId("status").textContent = message;
  byId("status").classList.toggle("error", error);
}

async function selectSource(value) {
  const revision = ++importRevision;
  byId("dataset").value = value;
  if (value === "real") {
    stop();
    byId("dataset").setAttribute("aria-busy", "true");
    setStatus("Loading historical market data…");
    try {
      historical ??= await SnapshotData.unpack(HistoricalReplay);
      if (revision !== importRevision) return;
    } catch (error) {
      if (revision !== importRevision) return;
      byId("dataset").setAttribute("aria-busy", "false");
      byId("dataset").value = source;
      setStatus("Historical replay could not load. " + error.message, true);
      return;
    }
  }
  byId("dataset").setAttribute("aria-busy", "false");
  source = value;
  if (value === "real") {
    load(historical, "Historical market data", Math.min(historyLength, historical.length) - 1);
    setStatus("Historical Level-2 replay. Time is shown in the source market clock.");
  } else if (value === "import") {
    load(imported.records, imported.name);
    setStatus("Loaded " + imported.records.length + " snapshots.");
  } else if (value === "live") {
    load([], "Live snapshots");
    setStatus("Waiting for snapshots from the external feed.");
  } else {
    load(SnapshotData.sample(), "Synthetic session", historyLength - 1);
    setStatus("Simulation loaded. Choose Import snapshots to replay your own data.");
  }
}

function pushSnapshot(snapshot) {
  if (source !== "live") throw new Error("Enable the external feed before pushing snapshots");
  const record = SnapshotData.normalize(snapshot, (frames.at(-1)?.index ?? -1) + 1);
  const atEnd = cursor === frames.length - 1 || !frames.length;
  if (!frames.length) resetCamera(record);
  if (frames.length === liveLimit) {
    frames.shift();
    cursor = Math.max(0, cursor - 1);
  }
  frames.push(record);
  if (atEnd && !playing) cursor = frames.length - 1;
  syncTransport();
  show();
  if (record.index === 0) setStatus("Receiving live snapshots. Seek back to inspect recent history.");
}

function resetView() {
  angle = initialAngle;
  zoom = 1;
  if (frames.length) {
    cameraPrice = midpoint(frames[cursor]) ?? cameraPrice;
    draw();
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await byId("instrument").requestFullscreen();
  } catch {
    setStatus("Full screen is unavailable in this browser or window.", true);
  }
}

play.addEventListener("click", togglePlayback);
byId("speed").addEventListener("change", () => { lastFrameTime = undefined; });
timeline.addEventListener("input", () => seek(Number(timeline.value)));
byId("file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const revision = ++importRevision;
  byId("dataset").setAttribute("aria-busy", "false");
  try {
    const content = await file.text();
    if (revision !== importRevision) return;
    imported = { records: SnapshotData.parse(content, file.name), name: file.name };
    byId("dataset").querySelector('option[value="import"]').disabled = false;
    selectSource("import");
  } catch (error) {
    if (revision === importRevision) {
      byId("dataset").value = source;
      setStatus("Import failed. " + error.message, true);
    }
  }
});
byId("sample").addEventListener("click", () => selectSource("sim"));
byId("dataset").addEventListener("change", event => selectSource(event.target.value));
byId("history").addEventListener("change", event => {
  historyLength = Number(event.target.value);
  draw();
});
byId("scroll").addEventListener("change", event => {
  settings.scroll = event.target.value;
  draw();
});
for (const key of ["follow", "glow", "reflection"]) {
  byId(key).addEventListener("change", event => {
    settings[key] = event.target.checked;
    if (frames.length) show();
  });
}
byId("show-performance").addEventListener("change", event => {
  byId("performance").hidden = !event.target.checked;
  draw();
});
byId("reset").addEventListener("click", resetView);
byId("fullscreen").addEventListener("click", toggleFullscreen);
chart.addEventListener("dblclick", resetView);
function setZoom(multiplier) {
  zoom = Math.max(.5, Math.min(2, zoom * multiplier));
  draw();
}
chart.addEventListener("pointerdown", event => {
  if (pointers.size >= 2 || event.button !== 0) return;
  chart.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, [event.clientX, event.clientY]);
});
chart.addEventListener("pointermove", event => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  const point = [event.clientX, event.clientY];
  pointers.set(event.pointerId, point);
  if (pointers.size === 2) {
    const [, other] = [...pointers].find(([id]) => id !== event.pointerId);
    const before = Math.hypot(previous[0] - other[0], previous[1] - other[1]);
    const after = Math.hypot(point[0] - other[0], point[1] - other[1]);
    if (before > 0) setZoom(after / before);
  } else {
    angle = Math.max(-1.1, Math.min(1.1, angle + (point[0] - previous[0]) * .008));
    draw();
  }
});
chart.addEventListener("lostpointercapture", event => pointers.delete(event.pointerId));
chart.addEventListener("wheel", event => {
  event.preventDefault();
  setZoom(Math.exp(-event.deltaY * .001));
}, { passive: false });
document.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest?.("input, select, button, textarea, summary, [contenteditable]")) return;
  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
  } else if (event.key.toLowerCase() === "r") resetView();
  else if (event.key.toLowerCase() === "f") toggleFullscreen();
});

window.OrderBook3D = Object.freeze({
  useExternalFeed: () => selectSource("live"),
  pushSnapshot,
  setSource(value) {
    if (!["sim", "real", "live"].includes(value)) throw new Error("Unknown data source");
    return selectSource(value);
  },
  seek,
  setSpeed(speed) {
    if (![1, 2, 4, 8].includes(speed)) throw new Error("Speed must be 1, 2, 4, or 8");
    byId("speed").value = speed;
    lastFrameTime = undefined;
  },
  resetView,
  pause() { stop(); draw(); }
});

byId("performance").hidden = true;
load(SnapshotData.sample(), "Synthetic session", historyLength - 1);
new ResizeObserver(() => draw()).observe(chart);
