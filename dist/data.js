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

  function normalize(snapshot, index) {
    if (!snapshot || typeof snapshot !== "object") throw new Error("Expected a snapshot object");
    const bids = levels(snapshot.bids, "bids");
    const asks = levels(snapshot.asks, "asks");
    const rawTime = snapshot.timestamp;
    const timestamp = rawTime == null ? null : typeof rawTime === "string" && !/^-?\d+(\.\d+)?$/.test(rawTime)
      ? Date.parse(rawTime) : number(rawTime, "timestamp");
    if (timestamp !== null && !Number.isFinite(new Date(timestamp).getTime())) throw new Error("Invalid timestamp");
    const last = snapshot.last == null ? null : number(snapshot.last, "last");
    return { timestamp, index, bids, asks, last };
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
    return Array.from({ length: 150 }, (_, index) => {
      const mid = 100 + Math.round((Math.sin(index / 11) * 1.2 + Math.sin(index / 27) * 2.4) * 4) / 4;
      const side = sign => Array.from({ length: 10 }, (_, level) => {
        const wave = Math.sin(level * 1.8 + index * .16 + sign) ** 2;
        const ridge = Math.exp(-((level - 4 - Math.sin(index / 10)) ** 2) / 4);
        return { price: mid + sign * (level + 1) * .25, size: 3 + 22 * wave + 35 * ridge };
      });
      return { index, timestamp: Date.UTC(2025, 0, 1, 9, 30, index), bids: side(-1), asks: side(1), last: mid + (index % 2 ? .25 : -.25) };
    });
  }
  return { parse, sample };
})();
