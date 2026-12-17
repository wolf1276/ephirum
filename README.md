# Ephirum

**Six players. One survivor. A voxel survival arena with fog of war, customizable characters, and Zama confidential test tokens.**

> ## 🎬 [Watch the Ephirum demo](https://x.com/ephirum/status/2132809113289871526)
> See Ephirum in action on X.

[Frontend](https://ephirum.vercel.app) · [Matchmaking guide](docs/matchmaking.md) · [Deployment review](docs/deployment-review.md) · [Screenshots](#screenshots)

![Ephirum title screen with character customization and map selection](docs/screenshots/01-title.png)

## Play

Choose your name, outfit, hat, cape, skin tone, and map on the title screen.

- **Play:** join a six-seat public queue. It starts when full or fills remaining seats with bots after 30 seconds.
- **Play with Friends:** create or join a private invite-code room. The host chooses whether to fill empty seats with bots.
- **Offline Practice:** open **How to Play → Try controls offline** for a free local match against five bots. No wallet or tokens required.

The four title-screen maps are **Christmas Village**, **Winter Ridge**, **Frostpeak Ruins**, and **Ember Keep**. Moonlit Woods remains available through `?map=moonlit-woods` for existing links.

| Control | Action |
| --- | --- |
| WASD / arrow keys / click ground | Move |
| Space | Melee attack, or shoot a lined-up opponent |
| F | Shoot bow |
| E | Use looted power |
| H | Toggle in-game help |
| M | Toggle sound |

Mobile has a touch D-pad and action buttons. Walls and tall grass block sight; nearby unseen footsteps produce directional warnings. Collect weapons, arrows, apples, and powers while staying inside the shrinking border. Last survivor wins. After the match, inspect the rankings, reveal the arena, or play again.

## Tokens and privacy

Play and Friends use **10 Ephirum test tokens per human entry** on Ethereum Sepolia. Rewards by finishing place are **30 / 18 / 9 / 3 / 0 / 0** tokens, paid by a sponsor treasury. Tied eliminations split the rewards for their places. Bots neither pay entry nor receive transfers. Test tokens have **no monetary value**.

There are two distinct online implementations:

| Mode | Gameplay | Confidentiality |
| --- | --- | --- |
| Play / Play with Friends | Authoritative match service; real-time 24×24 arena | Zama FHE / ERC-7984 protects token balances and transfers. Gameplay and rankings trust the match authority; gameplay is not FHE-executed. |
| Separate Sepolia FHE arena | Six-player simultaneous wait/move/melee rounds on a 6×6 board | Encrypted actions, positions, HP, authorized player views, and proof-bound terminal replay. |
| Offline Practice | Local browser simulation | No live FHE, token entry, or payout. |

The separate FHE interface remains accessible with an arena invite (`/#arena=1`). Terminal gameplay replay can become public; confidential token balances do not become public with it. See the [deployment manifests](zama/deployments/), [privacy and operation guide](docs/matchmaking.md), and [historical acceptance record](docs/acceptance-status.md).

**Status:** local gameplay, match-service fixtures, and contract mocks are testable. Online entry requires a configured service, reviewed contract identities, funded treasury, and wallet approval. The [match escrow journal](zama/deployments/match-escrow-sepolia.json) records deployment and treasury top-ups, with the Appwrite API/worker deployed and smoke-tested, but the full live wallet-to-payout lifecycle still unverified. An unconfigured build disables paid entry. Screenshots and local tests do not establish a completed live wallet-to-payout match. The hosted frontend may differ from this checkout.

## Run locally

Use **Node.js 22.18+** (or a later version supporting `--experimental-transform-types`). From the repository root:

```sh
npm --prefix app ci
npm --prefix app run dev -- --host 127.0.0.1 --port 5173
```

Open [localhost:5173](http://127.0.0.1:5173), then **How to Play → Try controls offline**. No environment file is needed for practice.

For online features, copy `app/.env.example` to `app/.env.local` and supply the public deployment settings. Vite loads that file from `app/`. Never put private keys or private RPC credentials in `VITE_*` variables.

The persistent Node match server has a separate configuration:

```sh
cp app/server/.env.example app/server/.env
# Fill the server-only RPC, authority key, contract addresses and allowed origin.
npm --prefix app run match:server
```

Use exactly one persistent Node server per database/authority. Railway/Docker configuration is in [`deploy/`](deploy/); mount durable storage at `/data`. An alternative Appwrite API/worker adapter is in [`app/appwrite/`](app/appwrite/). See [backend setup](docs/matchmaking.md#appwrite-backend) for its schema, environment, and build command. Backend source and bundles alone do not establish a deployed service.

## Development and verification

```sh
npm --prefix app test
npm --prefix app run build
npm --prefix app exec -- playwright install chromium
npm --prefix app run test:browser
npm --prefix app run capture:arenas   # regenerates public/arenas/*.png; needs the Chromium install above
npm --prefix app run build:appwrite

npm --prefix zama ci
npm --prefix zama run compile
npm --prefix zama test
npm --prefix zama run typecheck
```

Frontend tests cover rules, wallet guards, matchmaking, persistence, authentication, Appwrite locks/recovery, and browser flows. Browser fixtures mock wallet/chain boundaries. Contract tests use local FHEVM mocks, not live Sepolia proof acceptance. Solidity is pinned to 0.8.28, Cancun, optimizer 200 runs.

Deployment tooling and transaction requirements are documented in [deployment-tooling.md](docs/deployment-tooling.md). Keep credentials out of version control and use dedicated test signers. Existing evidence remains under [`docs/`](docs/).

## Screenshots

These are captures of the **local production build**, including dialogs and post-match states. Online screens show the actual disconnected/setup state; they do not simulate a funded wallet or claim live settlement. Results use accelerated local simulation time. Capture metadata is in [manifest.json](docs/screenshots/manifest.json).

Regenerate from the repository root:

```sh
npm --prefix app run screenshots
```

| How to Play | Public Play lobby |
| --- | --- |
| ![How to Play](docs/screenshots/02-how-to-play.png) | ![Public Play lobby](docs/screenshots/03-play-lobby.png) |

| Friends lobby | In-game help |
| --- | --- |
| ![Play with Friends lobby](docs/screenshots/04-friends-lobby.png) | ![In-game controls](docs/screenshots/05-in-game-help.png) |

| Christmas Village | Winter Ridge |
| --- | --- |
| ![Christmas Village offline gameplay](docs/screenshots/practice-christmas-village.png) | ![Winter Ridge offline gameplay](docs/screenshots/practice-winter-ridge.png) |

| Frostpeak Ruins | Ember Keep |
| --- | --- |
| ![Frostpeak Ruins offline gameplay](docs/screenshots/practice-frostpeak-ruins.png) | ![Ember Keep offline gameplay](docs/screenshots/practice-ember-keep.png) |

| Elimination | Delayed spectator view |
| --- | --- |
| ![Offline elimination screen](docs/screenshots/12-elimination.png) | ![Offline spectator view](docs/screenshots/13-spectator.png) |

| Match results | Post-match arena reveal |
| --- | --- |
| ![Offline match results](docs/screenshots/06-results.png) | ![Revealed arena](docs/screenshots/07-arena-reveal.png) |

| Separate Sepolia FHE arena | Sepolia arena picker |
| --- | --- |
| ![Disconnected FHE arena interface](docs/screenshots/08-sepolia-arena.png) | ![Sepolia arena selection](docs/screenshots/09-sepolia-map-picker.png) |

| Mobile title | Mobile gameplay |
| --- | --- |
| ![Mobile title screen](docs/screenshots/10-mobile-title.png) | ![Mobile offline practice with touch controls](docs/screenshots/11-mobile-practice.png) |

## Project layout

| Path | Purpose |
| --- | --- |
| `app/src/game/` | Voxel rendering, local simulation, bots, sound, HUD |
| `app/src/lib/match/`, `app/src/ui/match-lobby.ts` | Online wallet entry, remote engine, queue and friend rooms |
| `app/server/` | Persistent Node match authority and settlement service |
| `app/appwrite/` | Appwrite API/worker backend and database schema |
| `app/src/lib/zama/` | Separate FHE arena wallet, encryption, authorized views and transactions |
| `zama/contracts/`, `zama/test/` | Contracts and local FHEVM tests |
| `zama/deployments/` | Deployment journals and verification artifacts |
| `shared/` | Shared map data |
| `graphify-out/` | Code knowledge graph and generated navigation views |

## License

Copyright (c) 2026 Ephirum. Released under the [MIT License](LICENSE).

Required third-party copyright notices are retained in the license and source headers.
