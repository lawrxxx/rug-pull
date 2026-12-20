/**
 * Verify the MagicBlock TEE endpoint's Intel TDX attestation, the same check
 * the game UI runs. Usage: npm run verify-tee [-- <er url>]
 * A pass means a fresh quote over our random challenge came from genuine TDX
 * hardware (Intel cert chain via Phala's PCCS). It does not pin which code runs
 * inside: MagicBlock does not publish reference measurements.
 */
import { verifyTeeRpcIntegrity } from "@magicblock-labs/ephemeral-rollups-sdk";

const url = (process.argv[2] ?? process.env.NEXT_PUBLIC_ER_URL ?? "https://devnet-tee.magicblock.app").replace(/\/+$/, "");
verifyTeeRpcIntegrity(url).then(
  () => console.log(`✅ ${url}: Intel TDX attestation verified (fresh challenge, Intel-signed quote)`),
  (e) => {
    console.error(`❌ ${url}: attestation failed: ${e?.message ?? e}`);
    process.exit(1);
  },
);
