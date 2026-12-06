"use strict";

const SnapshotData = (() => {
  function number(value, label) {
    const result = typeof value === "number" || (typeof value === "string" && value.trim())
      ? Number(value) : NaN;
    if (!Number.isFinite(result)) throw new Error(label + " must be a finite number");
    return result;
  }

  function levels(entries, side) {
    if (!Array.isArray(entries)) throw new Error(side + " must be an array");
    return entries.map(entry => {
      const price = number(Array.isArray(entry) ? entry[0] : entry?.price, side + " price");
      const size = number(Array.isArray(entry) ? entry[1] : entry?.size, side + " size");
      if (size < 0) throw new Error(side + " size must be nonnegative");
      return { price, size };
    }).filter(level => level.size > 0).sort((a, b) => side === "bids" ? b.price - a.price : a.price - b.price);
  }

  function normalize(snapshot, index, marketSecond = null) {
    if (!snapshot || typeof snapshot !== "object") throw new Error("Expected a snapshot object");
    const bids = levels(snapshot.bids, "bids");
    const asks = levels(snapshot.asks, "asks");
    const rawTime = snapshot.timestamp;
    const timestamp = rawTime == null ? null : typeof rawTime === "string" && !/^-?\d+(\.\d+)?$/.test(rawTime)
      ? Date.parse(rawTime) : number(rawTime, "timestamp");
    if (timestamp !== null && !Number.isFinite(new Date(timestamp).getTime())) throw new Error("Invalid timestamp");
    const last = snapshot.last == null ? null : number(snapshot.last, "last");
    const mid = snapshot.mid == null ? null : number(snapshot.mid, "mid");
    const tickSize = snapshot.tickSize == null ? null : number(snapshot.tickSize, "tick size");
    if (tickSize !== null && tickSize <= 0) throw new Error("Tick size must be positive");
    const trades = snapshot.trades ?? [];
    if (!Array.isArray(trades)) throw new Error("Trades must be an array");
    const executions = trades.map(trade => {
      if (!["buy", "sell"].includes(trade?.side)) throw new Error("Trade side must be buy or sell");
      const price = number(trade.price, "trade price");
      const size = number(trade.size, "trade size");
      if (size <= 0) throw new Error("Trade size must be positive");
      return { price, size, side: trade.side };
    });
    return { timestamp, index, marketSecond, bids, asks, mid, tickSize, last: last ?? mid, trades: executions };
  }

  function csvRows(text) {
    const rows = [];
    let row = [], field = "", quoted = false, closed = false;
    for (let index = 0; index < text.length; index++) {
      const char = text[index];
      if (quoted) {
        if (char === '"' && text[index + 1] === '"') {
          field += '"';
          index++;
        } else if (char === '"') {
          quoted = false;
          closed = true;
        } else field += char;
      } else if (char === "," || char === "\n" || char === "\r") {
        row.push(field.trim());
        field = "";
        closed = false;
        if (char !== ",") {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (char === "\r" && text[index + 1] === "\n") index++;
        }
      } else if (char === '"' && !field && !closed) quoted = true;
      else if (char === '"' || closed) throw new Error("Invalid CSV quoting");
      else field += char;
    }
    if (quoted) throw new Error("Unclosed CSV quote");
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function parseCsv(text) {
    const [headers = [], ...rows] = csvRows(text);
    const columns = headers.map(header => header.toLowerCase());
    const required = ["timestamp", "side", "price", "size"];
    if (required.some(key => !columns.includes(key))) throw new Error("CSV needs timestamp, side, price, size columns");
    const grouped = new Map();
    rows.forEach((row, index) => {
      const get = key => row[columns.indexOf(key)];
      const timestamp = get("timestamp");
      const side = get("side")?.toLowerCase();
      if (row.length !== columns.length || !timestamp || !["bid", "ask"].includes(side)) {
        throw new Error("Invalid CSV record " + (index + 2));
      }
      if (!grouped.has(timestamp)) grouped.set(timestamp, { timestamp, bids: [], asks: [] });
      const snapshot = grouped.get(timestamp);
      snapshot[side === "bid" ? "bids" : "asks"].push([get("price"), get("size")]);
      if (get("last")) snapshot.last = get("last");
    });
    return [...grouped.values()];
  }

  function parse(text, filename) {
    const extension = filename.toLowerCase().split(".").pop();
    const content = text.replace(/^\uFEFF/, "");
    let snapshots;
    if (extension === "csv") snapshots = parseCsv(content);
    else if (extension === "json") {
      const parsed = JSON.parse(content);
      snapshots = parsed?.snapshots ?? parsed;
    } else if (extension === "ndjson" || extension === "jsonl") {
      snapshots = content.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
        try { return JSON.parse(line); }
        catch { throw new Error("Invalid JSON at record " + (index + 1)); }
      });
    } else throw new Error("Choose a CSV, JSON, or NDJSON file");
    if (!Array.isArray(snapshots) || snapshots.length === 0) throw new Error("Expected at least one snapshot");
    const frames = snapshots.map((snapshot, index) => {
      try { return normalize(snapshot, index); }
      catch (error) { throw new Error("Snapshot " + (index + 1) + ": " + error.message); }
    });
    if (frames.every(frame => frame.timestamp !== null)) frames.sort((a, b) => a.timestamp - b.timestamp);
    return frames;
  }

  function sample() {
    // Seed the simulation so replay and Restore sample use the same session.
    let seed = 142879;
    function random() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    }
    function orderSize() {
      const typical = 1 + Math.floor(-Math.log(1 - random()) * 6);
      return random() < .04 ? typical + 20 + Math.floor(random() * 35) : typical;
    }

    // Work in integer ticks and keep resting orders in time priority.
    const origin = 10000;
    const sides = [
      { step: -1, queues: new Map([[origin - 1, [3, 9, 5]]]) },
      { step: 1, queues: new Map([[origin, [7, 4, 12]]]) }
    ];
    const best = ({ step, queues }) => step * Math.min(...Array.from(queues.keys(), tick => tick * step));
    function maintainDepth(side) {
      const quote = best(side);
      for (const tick of side.queues.keys()) {
        if ((tick - quote) * side.step >= 9) side.queues.delete(tick);
      }
      for (let distance = 1; distance < 9; distance++) {
        const tick = quote + side.step * distance;
        if (!side.queues.has(tick) && (distance === 1 || random() < .47)) {
          const count = 1 + Math.floor(random() * 4);
          side.queues.set(tick, Array.from({ length: count }, orderSize));
        }
      }
    }
    sides.forEach(maintainDepth);

    function updateQuotes(side, opposite) {
      const quote = best(side);
      const spread = (quote - best(opposite)) * side.step;
      const tick = spread > 1 && random() < .55
        ? quote - side.step
        : quote + side.step * Math.floor(random() ** 2 * 9);
      const queue = side.queues.get(tick) ?? [];
      if (queue.length && random() < .46) {
        queue.splice(Math.floor(random() * queue.length), 1);
      } else {
        queue.push(orderSize());
      }
      if (queue.length) side.queues.set(tick, queue);
      else side.queues.delete(tick);
      maintainDepth(side);
    }

    let last = origin;
    function trade(side, remaining, trades) {
      while (remaining > 0 && side.queues.size > 1) {
        const tick = best(side);
        const queue = side.queues.get(tick);
        const filled = Math.min(remaining, queue[0]);
        last = tick;
        trades.push({ price: tick / 100, size: filled, side: side.step === 1 ? "buy" : "sell" });
        remaining -= filled;
        queue[0] -= filled;
        if (queue[0] === 0) queue.shift();
        if (!queue.length) side.queues.delete(tick);
      }
      maintainDepth(side);
    }

    const orders = side => [...side.queues]
      .sort(([a], [b]) => (a - b) * side.step)
      .flatMap(([tick, queue]) => queue.map(size => ({ price: tick / 100, size })));
    return Array.from({ length: 300 }, (_, index) => {
      const events = Math.floor(random() * 6);
      const trades = [];
      for (let event = 0; event < events; event++) {
        if (random() < .34) {
          const mid = (best(sides[0]) + best(sides[1])) / 2;
          const buyChance = .5 - Math.max(-.3, Math.min(.3, (mid - origin) / 100));
          trade(random() < buyChance ? sides[1] : sides[0], orderSize(), trades);
        } else {
          const side = random() < .5 ? 0 : 1;
          updateQuotes(sides[side], sides[1 - side]);
        }
      }
      return {
        index, timestamp: Date.UTC(2025, 0, 2, 14, 30, index),
        bids: orders(sides[0]), asks: orders(sides[1]), last: last / 100, tickSize: .01, trades
      };
    });
  }
  async function unpack({ day, fields, scale, tick, clockOffset }) {
    if (fields !== 26 || !Number.isInteger(day.count) || day.count < 1 || !(scale > 0) || !(tick > 0)) {
      throw new Error("Invalid historical replay metadata");
    }
    const bytes = Uint8Array.from(atob(day.gz), char => char.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const records = new DataView(await new Response(stream).arrayBuffer());
    if (records.byteLength !== day.count * fields * 2) throw new Error("Incomplete historical replay");
    return Array.from({ length: day.count }, (_, index) => {
      const field = position => records.getInt16((index * fields + position) * 2, true);
      const price = position => field(position) / scale;
      const levels = (priceStart, sizeStart) => Array.from({ length: 5 }, (_, level) =>
        ({ price: price(priceStart + level), size: field(sizeStart + level) }))
        .filter(level => level.price > 0 && level.size > 0);
      const trades = [];
      if (field(22) > 0) trades.push({ price: price(24), size: field(22), side: "buy" });
      if (field(23) > 0) trades.push({ price: price(25), size: field(23), side: "sell" });
      return normalize({
        bids: levels(12, 17), asks: levels(2, 7), last: price(1), tickSize: tick, trades
      }, index, field(0) + clockOffset);
    });
  }

  return { parse, sample, normalize, unpack };
})();
