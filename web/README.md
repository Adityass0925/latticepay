# LatticePay web app

Vite + React + wagmi + RainbowKit with the QoreX wallet, scaffolded with
`npx create-qorechain-dapp web -t viem-wagmi --network testnet`.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build
```

It reads the payroll address from `src/deployment.json` (written by
`npm run deploy` in `../contracts`) or from `?payroll=0x...` in the URL.
See the main [README](../README.md).
