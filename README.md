# Depth Lab

Open `dist/index.html` in a browser for an offline order book replay. Use the synthetic session or import your own Level-2 snapshots. The chart places price along the horizontal axis, resting size on the vertical axis, and recent snapshots along the depth axis.

## Import data

- **CSV** uses `timestamp,side,price,size` with an optional `last` column. Each row represents a price level. Rows sharing the same timestamp string form one snapshot. Use `bid` and `ask` in the side column.
- **JSON** accepts an array of snapshots or an object with a `snapshots` array. Each snapshot includes `bids` and `asks` arrays. Levels can be `[price, size]` pairs or `{"price":100,"size":5}` objects.
- **NDJSON / JSONL** accepts the same JSON snapshot objects, one per line.

JSON snapshots can include `timestamp` and `last`. Use ISO 8601 or Unix milliseconds for timestamps. When every snapshot has a timestamp, the demo sorts them chronologically. At 1×, replay advances one snapshot per second. Use the examples in the page to try each format. Convert exchange-specific data and order-book deltas into full snapshots before importing.

## Reference repository

[OrderBook3D](https://github.com/zjusharkyu/orderbook3d) builds its offline replay from Level-2 CSV snapshots in `data/tick/`. Its documented runtime feed accepts JavaScript snapshot objects through `OrderBook3D.pushSnapshot()` after `useExternalFeed()`. The CSV format above is specific to Depth Lab.
