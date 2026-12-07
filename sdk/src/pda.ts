import { PublicKey } from "@solana/web3.js";
import { AuthorityKind, BPF_LOADER_UPGRADEABLE, PROGRAM_ID } from "./constants.js";
import { enc, u64le } from "./bytes.js";

const find = (seeds: Uint8Array[], program = PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];

/** [b"vault", owner_at_creation, vault_id u64 LE] */
export const vaultAddress = (ownerAtCreation: PublicKey, vaultId: bigint | number = 1) =>
  find([enc.encode("vault"), ownerAtCreation.toBytes(), u64le(vaultId)]);
/** [b"signer", vault]: holds authorities and the treasury. */
export const vaultSignerAddress = (vault: PublicKey) => find([enc.encode("signer"), vault.toBytes()]);
/** [b"staged", vault]: new Falcon key during rotation. */
export const stagedKeyAddress = (vault: PublicKey) => find([enc.encode("staged"), vault.toBytes()]);
/** [b"asset", vault, asset, [kind]] */
export const authorityRecordAddress = (vault: PublicKey, asset: PublicKey, kind: AuthorityKind) =>
  find([enc.encode("asset"), vault.toBytes(), asset.toBytes(), new Uint8Array([kind])]);
export const programDataAddress = (program: PublicKey) => find([program.toBytes()], BPF_LOADER_UPGRADEABLE);
