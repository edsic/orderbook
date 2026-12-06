# Depth Lab

Depth Lab replays an order book in 3D. Each resting order is a block whose height represents its size. Orders at the same price stack vertically, and recent snapshots recede into the chart. The front axis marks the current snapshot’s prices and the depth axis labels snapshot times where space permits. Timestamps use UTC for simulation, imports, and live snapshots, and the source market clock for the bundled historical replay.

Depth Lab opens with five minutes of simulated order arrivals, cancellations, and fills on a 0.01 price grid. In **Replay and chart settings**, switch to **Historical market data** to replay a bundled Level-2 session with 12,467 one-second records. Historical depth is aggregated by price. Trade blocks show active buys and sells along the midpoint, with size indicating executed volume. The white line tracks the last trade price.

## Start the demo server

With Python 3 installed, run this command from the repository root:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. Press `Ctrl+C` in the terminal to stop the server.

You can also open `dist/index.html` directly in your browser. Both built-in sources work offline. Historical replay requires a browser with `DecompressionStream` support.

## Run with Docker

With Docker running, build and start the container from the repository root.

```sh
docker build -t depth-lab .
docker run --rm -p 127.0.0.1:8000:80 depth-lab
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. Press `Ctrl+C` to stop the container. The image serves the files in `dist/` using NGINX on Alpine.

## Controls

- Drag to orbit. Scroll or pinch to zoom.
- Double-click the chart or press **R** to reset the view.
- Press **Space** to pause or play, **F** to toggle full screen, and use the timeline to seek. Speed ranges from 1× to 8×.
- Settings include a 10–60 second history, smooth or step scrolling, camera follow, glow, floor reflections, and render stats. Prices share a fixed horizontal scale. With follow enabled, the camera holds its position through small moves before tracking larger ones.

## Import data

- **CSV** uses `timestamp,side,price,size` with an optional `last` column. Each row represents one order or an aggregate supplied by your data. Rows sharing the same timestamp string form one snapshot. Use `bid` and `ask` in the side column.
- **JSON** accepts an array of snapshots or an object with a `snapshots` array. Each snapshot includes `bids` and `asks` arrays. Entries can be `[price, size]` pairs or `{"price":100,"size":5}` objects.
- **NDJSON / JSONL** accepts the same JSON snapshot objects, one per line.

Repeat a price within a side to display multiple orders at that price. A feed that supplies one aggregate per price produces one block per price. The chart displays up to 40 distinct prices per side, starting at the best quotes.

JSON snapshots can include `timestamp`, `last`, `mid`, `tickSize`, and `trades`. Each trade has a numeric `price`, a positive `size`, and a `side` of `buy` or `sell`. Use ISO 8601 or Unix milliseconds for timestamps. When every snapshot has a timestamp, the demo sorts them chronologically. At 1×, replay advances one snapshot per second. Use the examples in the page to try each format. Convert exchange-specific data and order-book deltas into full snapshots before importing.

## Live snapshots

An integration running in the same page can supply full snapshots through the browser API. This example switches sources and adds the first frame.

```js
OrderBook3D.useExternalFeed();
OrderBook3D.pushSnapshot({
  mid: 100.01,
  last: 100.02,
  tickSize: 0.01,
  bids: [{ price: 100, size: 12 }, { price: 100, size: 4 }],
  asks: [{ price: 100.02, size: 8 }],
  trades: [{ price: 100.02, size: 5, side: "buy" }]
});
```

Call `pushSnapshot` again for each new snapshot. Incoming frames appear automatically at the end of the timeline. The live buffer retains the last 3,600 frames and supports scrubbing. The integration supplies the connection and converts exchange-specific updates into snapshots.

`setSource("real" | "sim" | "live")` switches sources. The API also exposes `seek(index)` with a zero-based frame index, `setSpeed(1 | 2 | 4 | 8)`, `resetView()`, and `pause()`.

## Project files and checks

Open `dist/index.html` to run the app. The browser loads the renderer and controls from `dist/app.js`, the import parser and data sources from `dist/data.js`, the bundled historical data from `dist/history.js`, and styles from `dist/style.css`.

No dependencies or build step are required for the demo. With Node.js 18 or later, run these commands from the repository root. The first makes a portable HTML file you can open or share on its own.

```sh
node tools/build-standalone.cjs > /tmp/depth-lab.html
node --test tests/*.test.cjs
node --test --test-name-pattern="same price" tests/orderbook.test.cjs
```

## Historical data attribution

The bundled historical session comes from OrderBook3D’s packed Level-2 dataset. Its MIT notice is included in `dist/history.LICENSE.txt` and in the portable HTML. [OrderBook3D](https://github.com/zjusharkyu/orderbook3d) · [Historical data format](https://github.com/zjusharkyu/orderbook3d/blob/main/docs/data-format.md)
