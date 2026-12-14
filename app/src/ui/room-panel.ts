import { roomCode, roomId, roomInvite, roomFromInvite } from "../lib/zama/room-code";
import { lobbyStatus } from "../lib/zama/room-state";
import { readPublicConfig, type PublicConfig } from "../lib/zama/config";
import { WalletSession, SEPOLIA_CHAIN_ID, type WalletProvider } from "../lib/zama/wallet-session";
import type { openGameClient } from "../lib/zama/game-client";
import type { ArenaView } from "../game/arena-view";

class RoomError extends Error {}

type Client = Awaited<ReturnType<typeof openGameClient>>;

export function mountRoomPanel(container: HTMLElement, canvas: HTMLElement, show: () => void, skin: () => number) {
  container.innerHTML = `<h2>Play with Code</h2>
    <div class="room-entry"><button id="create-room" type="button">Create Room</button><span>or</span>
    <label for="room-code">Room code</label><input id="room-code" placeholder="E6-…" maxlength="60" autocomplete="off" spellcheck="false">
    <button id="join-room" type="button">Join</button></div>
    <div id="room-details" hidden><output id="room-code-output"></output>
    <button id="copy-code" type="button">Copy code</button><button id="copy-invite" type="button">Copy invite link</button>
    <p id="room-seats" aria-live="polite">Confirmed seats 0/6</p></div>
    <input id="room-copy-fallback" aria-label="Select and copy" readonly hidden>
    <p id="room-status" role="status" aria-live="polite">Create a fresh room or enter a friend’s code.</p>
    <div id="room-wallet" hidden><p>Entry uses 10 free test tokens. Gameplay becomes public after the match, including cancellation.</p>
    <button id="room-next" type="button">Connect wallet</button><button id="room-retry" type="button" hidden>Check transaction / retry</button></div>
    <div id="room-planning" hidden><p id="room-round"></p><div class="room-actions">
    <button data-move="1">North</button><button data-move="2">East</button><button data-move="3">South</button><button data-move="4">West</button><button data-move="5">Attack</button><button data-move="0">Wait</button></div></div>
    <button id="room-settle" type="button" hidden>Claim result</button><button id="room-replay" type="button" hidden>Reveal &amp; verify replay</button>
    <textarea id="room-replay-json" aria-label="Verified replay JSON" readonly hidden></textarea>`;
  const el = <T extends HTMLElement>(id: string) => container.querySelector<T>(`#${id}`)!;
  const input = el<HTMLInputElement>("room-code"), status = el("room-status"), next = el<HTMLButtonElement>("room-next");
  const retry = el<HTMLButtonElement>("room-retry"), create = el<HTMLButtonElement>("create-room"), join = el<HTMLButtonElement>("join-room");
  let config: Readonly<PublicConfig> | undefined;
  try { config = readPublicConfig(import.meta.env); } catch { /* Fail closed at the action boundary. */ }
  const ethereum = (window as Window & { ethereum?: WalletProvider }).ethereum;
  let client: Client | undefined, session: WalletSession | undefined, renderer: ArenaView | undefined;
  let id: bigint | undefined, busy = false, polling = false, generation = 0, paused = false, creating = false, active = false;
  let step: "connect" | "switch" | "mint" | "authorize" | "join" | "confirm" | "advance" = "connect";
  let minted = false, viewedRound = 0n, timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => BigInt(Math.floor(Date.now() / 1000));
  const clearView = () => { renderer?.dispose(); renderer = undefined; viewedRound = 0n; canvas.hidden = true; el("room-planning").hidden = true; };
  const resetIdentity = () => {
    generation++; client?.dispose(); client = undefined; minted = false; paused = true; clearView();
    step = "connect"; next.textContent = "Connect wallet"; next.hidden = false;
  };
  if (ethereum && typeof ethereum.on === "function" && typeof ethereum.removeListener === "function") session = new WalletSession(ethereum, resetIdentity);
  const clientForWallet = async () => {
    if (!config) throw new RoomError("6×6 deployment unavailable. Deployment review and public configuration are required.");
    if (!session || !ethereum) throw new RoomError("Install an Ethereum wallet to join on Sepolia.");
    if (!client) {
      const version = generation;
      const { openGameClient } = await import("../lib/zama/game-client");
      const opened = await openGameClient(config, ethereum as Parameters<typeof openGameClient>[1], session);
      if (version !== generation || !active) { opened.dispose(); throw new RoomError("Wallet changed. Reconnect."); }
      try { await opened.requireSixBoard(); } catch { opened.dispose(); throw new RoomError("A separately reviewed 6×6 deployment is required. The existing 8×8 arena is unchanged."); }
      client = opened;
    }
    return client;
  };
  const setStep = (value: typeof step, label: string) => { step = value; next.textContent = label; next.hidden = false; };
  const selectRoom = (value: bigint) => {
    generation++; id = value; container.querySelector<HTMLElement>(".room-entry")!.hidden = true; input.value = roomCode(value); el("room-code-output").textContent = input.value;
    el("room-details").hidden = false; el("room-wallet").hidden = false;
    clearView();
  };
  const creationKey = () => `ephirum:room-create:${config?.arenaAddress}:${session?.snapshot().account}`;
  const run = async (operation: () => Promise<void>) => {
    if (busy || !active) return;
    busy = true; paused = true;
    for (const button of container.querySelectorAll<HTMLButtonElement>("button")) button.disabled = true;
    try { await operation(); if (active) { paused = false; retry.hidden = true; } }
    catch (error) {
      const pending = client?.tracker.snapshot();
      if (active) {
        status.textContent = pending ? `Transaction inclusion uncertain (${pending.hash ?? "hash unavailable"}). Check before retrying; no resend was made.`
          : error instanceof RoomError ? error.message : "Wallet request failed or was rejected. Check the network and retry.";
        retry.hidden = false;
      }
    } finally {
      busy = false;
      for (const button of container.querySelectorAll<HTMLButtonElement>("button")) button.disabled = false;
      if (active && !paused) schedule(0);
    }
  };
  const poll = async () => {
    if (!active || busy || polling || paused || !id || !client) return;
    const version = generation, selected = id, c = client;
    polling = true;
    let readingView = false;
    const automatic = async (operation: () => Promise<unknown>) => {
      if (busy || version !== generation || selected !== id || !active) return;
      busy = true;
      for (const button of container.querySelectorAll<HTMLButtonElement>("button")) button.disabled = true;
      try { await operation(); }
      finally {
        busy = false;
        for (const button of container.querySelectorAll<HTMLButtonElement>("button")) button.disabled = false;
      }
    };
    try {
      const state = await c.readState(selected);
      if (version !== generation || selected !== id || !active) return;
      const lobby = lobbyStatus(state, session!.snapshot().account, now());
      el("room-seats").textContent = `Confirmed seats ${lobby.confirmed}/6`;
      if (lobby.error && state.phase === 0) {
        status.textContent = lobby.error; container.querySelector<HTMLElement>(".room-entry")!.hidden = false; next.hidden = true;
        if (lobby.own && now() >= state.lobbyDeadline) setStep("advance", "Close expired room for refunds");
        return;
      }
      if (state.phase === 0) {
        clearView();
        if (!lobby.own) {
          const authorized = minted ? await c.operatorAuthorized() : false;
          if (version !== generation || selected !== id || !active) return;
          setStep(!minted ? "mint" : authorized ? "join" : "authorize", !minted ? "Get free test tokens" : authorized ? "Join · deposit 10 test tokens" : "Authorize entry · 1 hour");
          status.textContent = "Confirm each required wallet action to reserve and fund your seat.";
        } else if (!lobby.own.confirmed) { setStep("confirm", "Confirm seat funding"); status.textContent = "Seat reserved. Verify its funding proof."; }
        else if (!lobby.own.funded) { next.hidden = true; status.textContent = "Seat funding failed. This room cannot start; claim the actual receipt after expiry."; }
        else { next.hidden = true; status.textContent = "Waiting for six confirmed funded seats…"; }
        if (lobby.ready && lobby.own) { status.textContent = "All six seats funded. Confirm the automatic start in your wallet."; await automatic(() => c.actions.start(selected)); }
      } else if ([1, 7, 8].includes(state.phase)) {
        clearView(); next.hidden = true;
        status.textContent = state.phase === 7 ? `Match finished · player ${state.result} wins.` : state.phase === 8 ? "Match finished · draw." : "Room expired.";
        el("room-settle").hidden = !lobby.own || (state.phase === 7 ? state.prizeClaimed || lobby.own.seat !== state.result - 1 : lobby.own.refunded);
        el("room-replay").hidden = false;
      } else {
        next.hidden = true;
        if (!lobby.own?.funded) { clearView(); throw new RoomError("Only funded players may load an authorized view."); }
        if (state.phase === 2) {
          if (viewedRound !== state.round) {
            clearView();
            let view; readingView = true;
            try { view = await c.readView(selected); }
            catch (error) {
              if (error instanceof Error && ["Snapshot became stale; refresh", "No active planning snapshot"].includes(error.message)) {
                status.textContent = "The round changed while decrypting. Loading the current round…";
                return;
              }
              throw error;
            }
            if (version !== generation || selected !== id || !active) return;
            const { ArenaView } = await import("../game/arena-view");
            if (version !== generation || selected !== id || !active) return;
            canvas.hidden = false;
            renderer = new ArenaView(canvas, { mapId: "six-arena", showObjective: false });
            renderer.render(view, { ownSkin: skin() }); viewedRound = view.round; readingView = false;
          }
          el("room-planning").hidden = false;
          el("room-round").textContent = `Round ${state.round} · choose one encrypted action`;
          for (const button of container.querySelectorAll<HTMLButtonElement>("[data-move]")) button.disabled = lobby.own.submitted || now() >= state.planningDeadline;
          status.textContent = lobby.own.submitted ? "Action confirmed. Waiting for the other players…" : "Move one tile, attack adjacent rivals, or wait. All moves resolve together.";
          if (state.players.every(player => player.submitted) || now() >= state.planningDeadline) {
            setStep("advance", "Resolve round");
            if (lobby.own.seat === 0) await automatic(() => c.actions.resolveRound(selected, state.round));
          }
        } else {
          clearView(); setStep("advance", "Continue match"); status.textContent = "Preparing the next encrypted state. Confirm the stage in your wallet.";
          if (lobby.own.seat === 0) await automatic(() => advance(c, selected, state.phase, state.round));
        }
      }
    } catch (error) {
      if (version === generation && active) {
        paused = true; retry.hidden = false;
        const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && /^[A-Z_]{2,40}$/.test(error.code) ? error.code : "UNAVAILABLE";
        const knownMessages: Record<string,string> = {
          "Invalid uint8 view plaintext":"VIEW_VALUE_TYPE", "Invalid decrypted snapshot length":"VIEW_LENGTH",
          "Invalid own state":"VIEW_OWN", "Invalid view values":"VIEW_VALUES", "Impossible visible opponent":"VIEW_VISIBILITY",
          "Failed to create WebGL context for ArenaView":"WEBGL_UNAVAILABLE",
        };
        status.dataset.errorCode = error instanceof Error ? knownMessages[error.message] ?? code : code;
        status.dataset.errorName = error instanceof Error ? error.name : "unknown";
        status.textContent = c.tracker.snapshot() ? "Transaction inclusion uncertain. Check pending transaction before retrying."
          : error instanceof RoomError ? error.message : readingView ? "Authorized snapshot unavailable. Check your decryption signature and retry." : "Invalid or unavailable room. Check the code, network and retry.";
      }
    } finally { polling = false; schedule(); }
  };
  const advance = async (c: Client, selected: bigint, phase: number, round: bigint) => {
    if (phase === 0) return c.actions.cancelExpiredLobby(selected);
    if (phase === 2) return c.actions.resolveRound(selected, round);
    if (phase === 6) return c.actions.finalizeRound(selected, round);
    const seat = await c.nextStage(selected, phase);
    if (seat < 0) return;
    if (phase === 3) return c.actions.prepareView(selected, seat);
    if (phase === 4) return c.actions.resolveMove(selected, round, seat);
    if (phase === 5) return c.actions.resolveDamage(selected, round, seat);
    throw new RoomError("Unsupported match phase.");
  };
  const schedule = (delay = 3500) => { clearTimeout(timer); if (active && !paused) timer = setTimeout(() => void poll(), delay); };
  const createFresh = async (c: Client) => {
      if (sessionStorage.getItem(creationKey())) throw new RoomError("A previous creation needs receipt investigation. Do not create again blindly.");
      sessionStorage.setItem(creationKey(), "pending");
      try {
        const version = generation;
        const created = await c.actions.create();
        if (version !== generation || !active) throw new RoomError("Wallet or room changed during creation. Inspect its receipt before retrying.");
        if (created === null) throw new RoomError("Creation confirmed but code unavailable. Inspect the receipt; do not create again.");
        selectRoom(created); sessionStorage.removeItem(creationKey()); creating = false;
      } catch (error) {
        if (!c.tracker.snapshot()) {
          // A confirmed-but-unidentified receipt retains the marker; an explicit rejection may retry.
          if (!(error instanceof Error && error.message.startsWith("Creation confirmed"))) sessionStorage.removeItem(creationKey());
        }
        throw error;
      }  };
  const enter = (make: boolean) => void run(async () => {
    if (!make) { try { selectRoom(roomId(input.value)); } catch { throw new RoomError("Invalid code. Use the complete E6 room code."); } }
    creating = make; el("room-wallet").hidden = false;
    if (!session?.snapshot().account) { setStep("connect", "Connect wallet"); status.textContent = "Connect a Sepolia wallet to continue."; return; }
    const c = await clientForWallet();
    if (make) await createFresh(c);
  });
  create.addEventListener("click", () => enter(true)); join.addEventListener("click", () => enter(false));
  next.addEventListener("click", () => void run(async () => {
    if (!session) throw new RoomError("Install an Ethereum wallet to join on Sepolia.");
    if (step === "connect") {
      const state = await session.connect();
      if (state.chainId !== SEPOLIA_CHAIN_ID) { setStep("switch", "Switch to Sepolia"); return; }
      await clientForWallet();
      if (creating) { creating = false; await createFresh(await clientForWallet()); }
      return;
    }
    if (step === "switch") { await session.switchToSepolia(); setStep("connect", "Reconnect on Sepolia"); return; }
    const c = await clientForWallet();
    if (!id) throw new RoomError("Enter a valid room code.");
    const state = await c.readState(id);
    const lobby = lobbyStatus(state, session.snapshot().account, now());
    if (lobby.error && !(step === "advance" && lobby.own && now() >= state.lobbyDeadline)) throw new RoomError(lobby.error);
    if (step === "mint") { await c.actions.mint(); minted = true; }
    else if (step === "authorize") await c.actions.authorizeEntry();
    else if (step === "join") { if (!lobby.own) await c.actions.join(id); }
    else if (step === "confirm") { if (lobby.own && !lobby.own.confirmed) await c.actions.confirmFunding(id, lobby.own.seat); }
    else await advance(c, id, state.phase, state.round);
  }));
  retry.addEventListener("click", () => void run(async () => {
    if (client?.tracker.snapshot()) {
      const label = client.tracker.snapshot()?.label, recovered = await client.reconcile();
      if (label === "createArena") {
        if (recovered === null) throw new RoomError("Creation confirmed but code unavailable. Inspect the receipt; do not create again.");
        selectRoom(recovered); sessionStorage.removeItem(creationKey());
      }
    } else if (session?.snapshot().account) await clientForWallet();
  }));
  for (const button of container.querySelectorAll<HTMLButtonElement>("[data-move]")) button.addEventListener("click", () => void run(async () => {
    const c = await clientForWallet(); if (!id) return;
    const state = await c.readState(id); await c.submitChosenAction(id, state.round, Number(button.dataset.move));
  }));
  for (const [button, link] of [["copy-code", false], ["copy-invite", true]] as const) el(button).addEventListener("click", () => void run(async () => {
    if (!id) return; const value = link ? roomInvite(location.href, roomCode(id)) : roomCode(id);
    try { await navigator.clipboard.writeText(value); status.textContent = link ? "Invite link copied." : "Code copied."; }
    catch { const fallback = el<HTMLInputElement>("room-copy-fallback"); fallback.hidden = false; fallback.value = value; fallback.focus(); fallback.select(); throw new RoomError("Clipboard unavailable. Select and copy the highlighted text."); }
  }));
  el("room-settle").addEventListener("click", () => void run(async () => {
    const c = await clientForWallet(); if (!id) return;
    const state = await c.readState(id); if (state.phase === 7) await c.actions.claimPrize(id); else await c.actions.claimRefund(id);
  }));
  el("room-replay").addEventListener("click", () => void run(async () => {
    const c = await clientForWallet(); if (!id) return;
    await c.revealReplay(id);
    const replay = await c.readReplay(id), output = el<HTMLTextAreaElement>("room-replay-json");
    output.value = JSON.stringify(replay, (_, value) => typeof value === "bigint" ? value.toString() : value, 2); output.hidden = false;
    status.textContent = "Replay proofs and 6×6 rules verified against the configured contract.";
  }));
  const applyInvite = () => {
    try { const code = roomFromInvite(location.hash); if (code) { show(); input.value = code; status.textContent = "Invite loaded. Join with your Sepolia wallet."; } }
    catch (error) { show(); status.textContent = error instanceof Error ? error.message : "Invalid invite."; }
  };
  window.addEventListener("hashchange", applyInvite);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearView(); else schedule(0); });
  return {
    applyInvite,
    setActive(value: boolean) { active = value; if (!value) { generation++; clearTimeout(timer); clearView(); } else schedule(0); },
    dispose() { active = false; clearTimeout(timer); clearView(); client?.dispose(); session?.dispose(); window.removeEventListener("hashchange", applyInvite); },
  };
}
