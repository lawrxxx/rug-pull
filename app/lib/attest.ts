"use client";
import { verifyTeeRpcIntegrity } from "@magicblock-labs/ephemeral-rollups-sdk";
import { useEffect, useState } from "react";

export type Attestation = { state: "checking" | "verified" | "failed"; error?: string };

/**
 * Asks the ER endpoint for a fresh Intel TDX quote over a random 64-byte
 * challenge and verifies it with the SDK (Intel cert chain via Phala's PCCS,
 * quote signature, challenge echoed in reportData).
 *
 * What a pass proves: the endpoint answered from inside genuine TDX hardware,
 * right now. What it does not prove: which code runs inside. MagicBlock does
 * not publish reference measurements (MRTD/RTMR), so nothing is pinned.
 */
export function useTeeAttestation(rpcUrl: string, enabled: boolean): Attestation | null {
  const [a, setA] = useState<Attestation | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setA({ state: "checking" });
    verifyTeeRpcIntegrity(rpcUrl.replace(/\/+$/, "")).then(
      () => live && setA({ state: "verified" }),
      (e) => live && setA({ state: "failed", error: String(e?.message ?? e).slice(0, 140) }),
    );
    return () => {
      live = false;
    };
  }, [rpcUrl, enabled]);
  return a;
}
