/**
 * Status, plain-English reasons, "what to do next" and points for one authority.
 * Wording is factual and neutral: it says what controls the authority and what that means,
 * never that a named protocol is "unsafe".
 */
import type { Controller } from "./resolve.js";
import { isOnCurve, KNOWN_PROGRAMS } from "./resolve.js";

export type Status = "quantum-exposed" | "partly-exposed" | "quantum-locked" | "immutable" | "unknown";

/** Status word + icon (never colour alone) + points toward the readiness score. */
export const STATUS: Record<Status, { label: string; icon: string; points: number }> = {
  "quantum-exposed": { label: "Quantum-exposed", icon: "✗", points: 0 },
  "partly-exposed": { label: "Partly exposed", icon: "◐", points: 50 },
  "quantum-locked": { label: "Quantum-locked", icon: "✓", points: 100 },
  immutable: { label: "Immutable", icon: "■", points: 100 },
  unknown: { label: "Unknown", icon: "?", points: 25 },
};
/** Weight of an authority in the target's score: critical ones can take funds or change code. */
export const WEIGHT = { critical: 3, normal: 1 } as const;

export type Role = "upgrade" | "mint" | "freeze" | "extension";
export interface Assessment { status: Status; label: string; icon: string; points: number; reasons: string[]; next: string }

const short = (k: string) => `${k.slice(0, 4)}…${k.slice(-4)}`;
const programName = (p: string) => (KNOWN_PROGRAMS[p] ? `${KNOWN_PROGRAMS[p]} (${short(p)})` : p);
const unit = (n: number, u: string) => `${n} ${u}${n === 1 ? "" : "s"}`;
const duration = (s: number) => (s >= 86400 ? unit(+(s / 86400).toFixed(1), "day") : s >= 3600 ? unit(+(s / 3600).toFixed(1), "hour")
  : s >= 60 ? unit(+(s / 60).toFixed(1), "minute") : unit(s, "second"));

const QUANTUM_KEY = "Its public key is onchain, so a quantum computer able to break Ed25519 could derive the private key and act alone.";

function lockAdvice(role: Role, assetKind: "program" | "mint"): string {
  if (role === "upgrade") return "Move the upgrade authority into a Candado vault (`candado lock program`), or make the program immutable if it never needs another upgrade.";
  if (role === "mint") return "Move the mint authority into a Candado vault (`candado lock mint`), or revoke it if the supply should be fixed.";
  if (role === "freeze") return "Move the freeze authority into a Candado vault (`candado lock mint --freeze`), or revoke it if it isn't needed.";
  return assetKind === "mint"
    ? "Revoke this authority if it isn't needed. Candado vaults hold mint and freeze authorities; Token-2022 extension authorities aren't supported yet."
    : "Revoke this authority if it isn't needed.";
}

export function assess(c: Controller, role: Role, assetKind: "program" | "mint", roleName: string): Assessment {
  const make = (status: Status, reasons: string[], next: string): Assessment => ({ status, ...STATUS[status], reasons, next });
  switch (c.kind) {
    case "none": {
      if (role === "upgrade") return make("immutable", ["No upgrade authority: the program can never be changed, by anyone."], "Nothing to do. It can't be taken over, and it can't be patched either.");
      if (role === "mint") return make("immutable", ["No mint authority: the supply is fixed."], "Nothing to do.");
      if (role === "freeze") return make("immutable", ["No freeze authority: no one can freeze holders' accounts."], "Nothing to do.");
      return make("immutable", [`No ${roleName}: this power is disabled.`], "Nothing to do.");
    }
    case "ed25519":
      return make("quantum-exposed", [`Held by a single Ed25519 key (${c.key}). It may be protected off-chain (HSM, MPC), but onchain one Ed25519 signature is enough. ${QUANTUM_KEY}`], lockAdvice(role, assetKind));
    case "candado": {
      const reasons = [
        `Held by the signer of Candado vault ${c.vault}. Every action needs the owner's Ed25519 signature and a Falcon-512 signature verified onchain.`,
        `Recovery: the Falcon key alone can take control after a ${duration(c.recoveryDelaySecs)} public delay${c.demo ? " (demo vault: short delay for devnet demos)" : ""}.`,
      ];
      if (!c.active) {
        return make("unknown", [...reasons, "The vault is not activated yet (no Falcon proof of possession), so it can't act."], "Activate the vault (`candado vault create` does both steps).");
      }
      if (c.pendingRecovery) {
        const eta = new Date(c.pendingRecovery.etaUnix * 1000).toISOString();
        reasons.push(`A recovery to ${c.pendingRecovery.newOwner} is pending and can complete after ${eta}.`);
        return make("quantum-locked", reasons, `If you didn't start this recovery, cancel it before ${eta} (\`candado recover cancel\`).`);
      }
      return make("quantum-locked", reasons, "Nothing to do. Keep the Falcon key file and its passphrase backed up offline.");
    }
    case "squads-v4": {
      const voters = c.members.filter((m) => m.permissions.includes("vote"));
      const ed = c.members.filter((m) => m.ed25519).length;
      const reasons = [
        `Held by vault #${c.vaultIndex} of Squads v4 multisig ${c.multisig}: ${c.threshold} of ${voters.length} voting members must approve (${c.members.length} members in total).`,
        ed === c.members.length ? `All ${ed} members are Ed25519 keys. Their public keys are onchain, so a quantum computer able to break Ed25519 could derive them and sign as those members.` : `${ed} of ${c.members.length} members are Ed25519 keys; the others are program-derived addresses.`,
        c.timeLockSecs > 0 ? `Time lock: approved transactions wait ${duration(c.timeLockSecs)} before they can execute.` : "No time lock: approved transactions execute immediately.",
      ];
      if (c.configAuthority) {
        reasons.push(`Config authority ${c.configAuthority} can change members and threshold on its own, without a vote.`);
        if (isOnCurve(c.configAuthority)) {
          return make("quantum-exposed", reasons, "This one key can rewrite the multisig. Remove the config authority (make the multisig autonomous) and lock the authority with Candado.");
        }
      }
      if (c.threshold <= 1) {
        return make("quantum-exposed", reasons, "Any single member can act. Raise the threshold, and lock the authority with Candado to add a Falcon-512 factor.");
      }
      return make("partly-exposed", reasons, "Stronger than one key, but every signer is still Ed25519. Lock the authority with Candado to add a Falcon-512 factor.");
    }
    case "pda": {
      const progs = c.programsSeen.slice(0, 3).map(programName);
      const reasons = [`Held by a program-derived address (${c.key}): there is no private key; whatever program signs for it is in control.`];
      if (c.accountOwner && c.accountOwner !== "11111111111111111111111111111111") reasons.push(`The address is an account owned by program ${programName(c.accountOwner)}.`);
      if (progs.length) reasons.push(`Recent transactions that touch it invoke: ${progs.join(", ")}. The scanner doesn't decode these programs, so who controls them isn't known here.`);
      else if (c.historyChecked === 0 && !c.historyFailed) reasons.push("No transaction history was available to identify the controlling program.");
      else reasons.push(`None of the ${c.historyChecked} recent transactions checked identified the controlling program.`);
      if (c.historyFailed) reasons.push(`${c.historyFailed} recent transactions weren't checked (RPC rate limit or time budget); a scan with a faster RPC may identify it.`);
      return make("unknown", reasons, "Find out which program signs for this address and who governs it. If its signers are Ed25519 keys, the same quantum exposure applies.");
    }
  }
}

export function score(items: { status: Status; critical: boolean }[]): number | null {
  if (!items.length) return null;
  let p = 0, w = 0;
  for (const it of items) { const x = it.critical ? WEIGHT.critical : WEIGHT.normal; p += STATUS[it.status].points * x; w += x; }
  return Math.round(p / w);
}
