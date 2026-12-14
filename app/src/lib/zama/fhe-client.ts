import { MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { sepolia } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { retryDecryption } from "./decryption-retry.ts";
import { normalizeDecryptedView } from "./view.ts";
import type { WalletSession } from "./wallet-session";

type Ethereum = Parameters<typeof createConfig>[0]["ethereum"];
type Address = `0x${string}`;
const addressPattern = /^0x[0-9a-fA-F]{40}$/;
const handlePattern = /^0x[0-9a-fA-F]{64}$/;

/** Experimental adapter: live SDK/protocol compatibility is not yet established. */
export function createFheClient(ethereum: NonNullable<Ethereum>, arena: Address, session: WalletSession) {
  if (!addressPattern.test(arena) || /^0x0{40}$/i.test(arena)) throw new Error("Invalid arena address");
  const sdk = new ZamaSDK(createConfig({
    chains: [sepolia], ethereum,
    relayers: { [sepolia.id]: web() },
    storage: new MemoryStorage(), permitStorage: new MemoryStorage(),
    clearCredentialsOnWalletChange: true, telemetry: "off",
    transportKeyPairTTL: 86400, permitTTL: 1,
  }));
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    ethereum.removeListener("accountsChanged", dispose);
    ethereum.removeListener("chainChanged", dispose);
    ethereum.removeListener("disconnect", dispose);
    sdk.dispose();
  };
  ethereum.on("accountsChanged", dispose);
  ethereum.on("chainChanged", dispose);
  ethereum.on("disconnect", dispose);
  const active = () => { if (disposed) throw new Error("FHE client disposed"); };
  const checkHandles = (handles: readonly string[]) => {
    if (!handles.length || handles.length > 18 || handles.some(handle => !handlePattern.test(handle))) throw new Error("Invalid gameplay handle list");
  };
  return {
    async encryptAction(action: number) {
      active();
      if (!Number.isInteger(action) || action < 0 || action > 5) throw new Error("Invalid action");
      return session.runPrivate(async identity => {
        const result = await sdk.encrypt({ contractAddress: arena, userAddress: identity.account as Address,
          values: [{ type: "euint8", value: BigInt(action) }] });
        active();
        return result;
      });
    },
    async decryptView(handles: readonly Address[]) {
      active(); checkHandles(handles);
      return session.runPrivate(async () => {
        const values = await retryDecryption(() => { active(); return sdk.decryption.decryptValues(handles.map(encryptedValue => ({ encryptedValue, contractAddress: arena }))); });
        active();
        return normalizeDecryptedView(handles.map(handle => values[handle]));
      });
    },
    async publicDecrypt(handles: readonly Address[]) {
      active(); checkHandles(handles);
      const result = await retryDecryption(() => { active(); return sdk.decryption.decryptPublicValues([...new Set(handles)]); });
      active();
      // Caller must verify the returned proof against the authoritative stored handles.
      return result;
    },
    dispose,
  };
}
