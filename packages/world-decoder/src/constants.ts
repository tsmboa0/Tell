// Addresses observed on mainnet (see docs/world-onchain.md). Programs are upgradeable: re-verify.

export const WORLD_PROGRAM = "prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM";
export const DFLOW_PROGRAM = "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH";
export const JANUS_PROGRAM = "JanusXpm3gsW3c9ErNoUgHppL8dGLvZKB7uekkJEYFP";
export const MINT_MAKER_PROGRAM = "2DNbzPochEcyCcWMbL4d9S3u9QqQEj5bbe6cSZFvKsbh";
export const CASH_MINT = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const OUTCOME_METADATA_AUTHORITY = "A33ye74iKhkVFrteFbqgH2mdGBcLWm6gzvV5NrJaDcSP";

export const MAKER_PROGRAMS: Record<string, string> = {
  [JANUS_PROGRAM]: "janus",
  [MINT_MAKER_PROGRAM]: "mint-maker",
};

/** RPC config every caller must use: World sends version-1 transactions. */
export const GET_TRANSACTION_CONFIG = {
  encoding: "jsonParsed",
  maxSupportedTransactionVersion: 1,
  commitment: "confirmed",
} as const;

export const THIRD_MAKER_PROGRAM = "Tri3NG4HkZ6DddYPKoX2ehgkqFtDuej9Aspw5BmvSo4";
MAKER_PROGRAMS[THIRD_MAKER_PROGRAM] = "tri-maker";
export const DFLOW_LANDER = "LanderCPY8SMqLtqft8QHJSWe1efUTo8BSsqyGM6jXA";

/** Maker CASH wallets seen on mainnet. Learned automatically later; seeded so sells decode unambiguously. */
export const KNOWN_MAKER_WALLETS = new Set<string>([
  "7ZqA8dqjSE95wa6Nr2hSigwJ4bYLALjzjSjcSBFo7TCR", // mint-maker (2DNbzP) CASH wallet
  "4H6mGpUjmqMkHesdZim6AhrNkWtjqxPSBkjpM5LTGLw4", // JanusFI (inventory + CASH)
  "Ae52671Qs6UYCdvCmiEw3DVSNq3yfjMaZ3AjQHxJkw24", // tri-maker (Tri3NG4H)
]);

/** Fee recipient owners seen on every trade (largest share; likely World's platform fee). */
export const FEE_WALLETS = new Set<string>([
  "8psNvWTrdNTiVRNzAgsou9kETXNJm2SXZyaKuJraVRtf",
]);

/** Stablecoins users pay with; DFlow swaps them to CASH inside the trade. */
export const STABLE_MINTS = new Set<string>([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
