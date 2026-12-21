# Paperhands

**What if you had held?** Compare the SOL you received for a token with the estimated value of those same tokens today.

[Try Paperhands](https://afterlifeai.rip/paperhands) · [Read the guide](https://afterlifeai.rip/docs?id=paperhands) · [Afterlife on X](https://x.com/afterliferip)

Paperhands is the first independent rebuild from [Afterlife](https://afterlifeai.rip/). It was inspired by the wallet lookup at paperhands.gm.ai. We wrote our own calculation and implementation. This project has no affiliation with gm.ai.

## Run the sample

Use Node.js 22 or newer. There are no packages to install, no build step and no network access required for the sample or tests after cloning.

```sh
git clone https://github.com/afterliferip/paperhands.git
cd paperhands
node --test
node server.mjs
```

Open [127.0.0.1:4391](http://127.0.0.1:4391). Choose another port with the `PORT` environment variable if necessary. The server binds to the loopback interface and accepts only its local host and origin. Stop it with Ctrl+C.

The sample uses fictional tokens. Expand a row to see its calculation.

| Token | Received | Value at sample prices | Difference |
| --- | ---: | ---: | ---: |
| 400 GHOST | 1.2 SOL | 4.2 SOL | +3 SOL |
| 12,500 MOSS | 2.5 SOL | 1.5 SOL | −1 SOL |
| 500 DUSK | 0.8 SOL | Unknown | Excluded |

The total is **+2 SOL** across the two priced tokens. A missing quote never counts as zero.

## Look up a public wallet

Provide `HELIUS_API_KEY` to the local Node process through your existing secret manager. You can also provide `JUPITER_API_KEY` for authenticated price requests. Restart the server, enter a public Solana address, and select **Check sales**. Each lookup consumes provider quota. The server accepts one lookup at a time and up to five per minute.

Only use a public address. Never paste wallet secrets into the form, commit provider credentials, or put credentials in browser code. No wallet connection, signature or transfer is involved.

- Helius receives the public wallet address for [parsed transaction history](https://www.helius.dev/docs/api-reference/parsed-events/transaction-history). We also ask for a current Solana slot when checking prices.
- Jupiter receives a list of token mints for [token information and prices](https://developers.jup.ag/docs/tokens/token-information).
- The browser receives filtered sale receipts. Opening a transaction link takes you to Solscan. The app does not save lookups to disk.

## How to read the result

1. Read up to 100 recent finalized transactions. Keep successful token sales into SOL or wrapped SOL where the wallet signed.
2. Reconcile the amount sold and proceeds with transfers and the wallet’s balance changes. Account for network fees, changes in token account rent and forwarded wrapped SOL. Skip ambiguous routes.
3. Group receipts by exact mint, up to 30 mints. Compare the sold quantity with current token and SOL prices. A SOL price older than 300 slots or a token price older than 9,000 slots is excluded.
4. Convert the estimated value to whole lamports and subtract the SOL retained. Add the differences for priced rows only. The calculation uses integers for raw amounts and rounding. Display values are rounded.

A positive number means the same quantity would be worth more at the current quote. A negative number means the sale returned more. This is a hypothetical comparison. It ignores purchase cost, subsequent trades, market depth and execution price. It cannot measure portfolio profit.

An unavailable history provider produces an error. An unavailable quote leaves the receipt visible without a valuation. Failed parsing, unsupported swaps and sales beyond the mint limit can leave gaps. This window covers recent activity only.

## Build on it

- [Find and price sales](lib/sales.mjs) contains the receipt checks.
- [Read providers](lib/read.mjs) makes bounded requests to the two data sources.
- [Compare sales](web/compare.mjs) contains the sample and the calculation, which you can import independently.
- [Local server](server.mjs) serves the small [web interface](web/) and accepts a JSON object with a single `wallet` field at `POST /sales`.
- [Tests](test/) use synthetic transactions and local HTTP requests. Run `node --test` after changes.

If you add a new swap format, include a synthetic transaction that should count and a near miss that should be skipped. Keep new providers on the server. Please avoid posting wallet histories or credentials in bug reports.

## License

[MIT](LICENSE) · Afterlife contributors
