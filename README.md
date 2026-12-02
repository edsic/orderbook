# Depth Lab

Depth Lab replays an order book in 3D. Each resting order is a block whose height represents its size. Orders at the same price stack vertically, and recent snapshots recede into the chart. The front axis marks the current snapshot’s prices and shows labels where space permits.

The built-in demo simulates five minutes of order arrivals, cancellations, and partial or full fills on a 0.01 price grid.

## Start the demo server

With Python 3 installed, run this command from the repository root:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. Press `Ctrl+C` in the terminal to stop the server.

You can also open `dist/index.html` directly in your browser.

## Import data

- **CSV** uses `timestamp,side,price,size` with an optional `last` column. Each row represents one order or an aggregate supplied by your data. Rows sharing the same timestamp string form one snapshot. Use `bid` and `ask` in the side column.
- **JSON** accepts an array of snapshots or an object with a `snapshots` array. Each snapshot includes `bids` and `asks` arrays. Entries can be `[price, size]` pairs or `{"price":100,"size":5}` objects.
- **NDJSON / JSONL** accepts the same JSON snapshot objects, one per line.

Repeat a price within a side to display multiple orders at that price. A feed that supplies one aggregate per price produces one block per price. The chart displays up to 40 distinct prices per side, starting at the best quotes.

JSON snapshots can include `timestamp` and `last`. Use ISO 8601 or Unix milliseconds for timestamps. When every snapshot has a timestamp, the demo sorts them chronologically. At 1×, replay advances one snapshot per second. Use the examples in the page to try each format. Convert exchange-specific data and order-book deltas into full snapshots before importing.

## Project files and checks

Open `dist/index.html` to run the app. The browser loads the renderer in `dist/app.js`, the import parser and demo generator in `dist/data.js`, and styles in `dist/style.css`. There is no build step.

With Node.js 18 or later, run the checks from the repository root.

```sh
node --test tests/*.test.cjs
node --test --test-name-pattern="same price" tests/orderbook.test.cjs
```

## Reference repository

[OrderBook3D](https://github.com/zjusharkyu/orderbook3d) builds its offline replay from Level-2 CSV snapshots in `data/tick/`. Its documented runtime feed accepts JavaScript snapshot objects through `OrderBook3D.pushSnapshot()` after `useExternalFeed()`. The CSV format above is specific to Depth Lab.
