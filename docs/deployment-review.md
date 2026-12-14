> Historical 8×8 deployment snapshot. For the separately deployed 6×6 release, owner review, live match and current test evidence, see [six-player-release.md](six-player-release.md).

# Sepolia deployment trust review

The follow-up independent read-only review completed. It inspected the arena's token binding, escrow receipts, operator grants, payout and refund paths, recovery, and the browser transaction boundary. It identified a stale wallet dispatch window and a pending-state issue when ethers reports an explicit denial as `ACTION_REJECTED`. Both were corrected and re-reviewed.

Live Sepolia reads matched both deployment receipts and runtime hashes to the manifest and confirmed the arena's immutable token binding. Sourcify returned exact creation and runtime matches for both addresses. The frontend now pins that pair. Live six-wallet FHE, privacy and escrow acceptance remains open.

## Earlier failed review attempt

The production pair is deployed on Ethereum Sepolia and has exact Sourcify creation/runtime matches (see `zama/deployments/`). Those matches establish correspondence to submitted compiler inputs, not application security or live FHE acceptance.

A separate read-only Codex review was attempted against commit `3b385eb`. Requested scope: deployment/source evidence binding, contract escrow and recovery, operator grants, wallet lifecycle races, pending transaction handling and the pinned frontend trust boundary. The reviewer was required to query Graphify before source inspection, make no edits or transactions, avoid credentials and leave the null trust anchor unchanged.

The reviewer could not begin source inspection because its command sandbox failed:

```text
bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted
approval request failed
```

It returned no verified file:line findings and no readiness decision. This failed attempt is **not** an independent review, an approval, a clean security result or evidence that no blockers exist. No sandbox bypass was used to obtain an apparent approval.
