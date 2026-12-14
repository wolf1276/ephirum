import { SKINS, CAPES } from "../game/character";
import { HAT_STYLES, SKIN_TONES, readAppearance, saveAppearance } from "../game/appearance";

// Pixel silhouettes echo the same four cosmetics used by the voxel character.
const hats = ["", '<path fill="#f0c840" d="M20 22V12l6 5 6-8 6 8 6-5v10z"/><path fill="#e0304a" d="M30 17h4v4h-4z"/>', '<path fill="#e8e0d0" d="M20 23h-5v-7h-4V9h5v6h5zm24 0h5v-7h4V9h-5v6h-5z"/>', '<path fill="none" stroke="#fff2a0" stroke-width="3" d="M21 12h22v5H21z"/>', '<path fill="#4a3a9a" d="M16 23h32v-4h-8V9h-5V3h-7v7h-4v9h-8z"/><path fill="#ffe060" d="M30 12h4v4h-4z"/>'];
export function mountAppearancePicker(root: HTMLElement, onChange: () => void, allowName = true): void {
  const overlay = root.querySelector<HTMLElement>("#landing-appearance")!;
  const row = (key: string, label: string) => `<div class="look-row"><button type="button" data-cycle="${key}" data-step="-1" aria-label="Previous ${label}">◀</button><div><span>${label}</span><output id="look-${key}"></output></div><button type="button" data-cycle="${key}" data-step="1" aria-label="Next ${label}">▶</button></div>`;
  overlay.innerHTML = `<h2 id="appearance-title">Your hero</h2><label class="player-name-label" for="player-name">Name</label><div class="player-name-row"><input id="player-name" maxlength="24" autocomplete="nickname" placeholder="YOU"><button id="random-name" type="button" aria-label="Random name">Random</button></div>
    ${row("base", "Outfit")}${row("hat", "Hat")}${row("cape", "Cape")}
    <fieldset class="skin-colour-field"><legend>Skin colour</legend><div class="tone-options">${SKIN_TONES.map((tone, i) => `<button type="button" data-tone="${i}" aria-label="${tone.name}" title="${tone.name}" aria-pressed="false" style="--tone:${tone.color}"><span aria-hidden="true">✓</span></button>`).join("")}</div></fieldset>
    <button id="surprise-look" type="button">⚄ Surprise me</button><p id="appearance-status" role="status"></p>`;
  const fallback = document.createElement("div");
  fallback.id = "character-fallback";
  fallback.innerHTML = '<span id="fallback-name"></span><svg id="appearance-preview" viewBox="0 0 64 86" role="img" aria-label="Your character preview" shape-rendering="crispEdges"></svg>';
  root.querySelector("#title-screen")!.append(fallback);
  let appearance = readAppearance();
  const render = () => {
    overlay.querySelectorAll<HTMLButtonElement>("[data-hat]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.hat) === appearance.hat)));
    overlay.querySelectorAll<HTMLButtonElement>("[data-tone]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.tone) === appearance.tone)));
    const tone = SKIN_TONES[appearance.tone];
    const skin = SKINS[appearance.base ?? 0];
    fallback.querySelector("#fallback-name")!.textContent = appearance.name ?? "YOU";
    overlay.querySelector("#look-base")!.textContent = SKINS[appearance.base ?? 0].name;
    overlay.querySelector("#look-hat")!.textContent = HAT_STYLES[appearance.hat];
    overlay.querySelector("#look-cape")!.textContent = CAPES[appearance.cape ?? 0].name;
    const preview = fallback.querySelector("#appearance-preview")!;
    preview.setAttribute("aria-label", `${HAT_STYLES[appearance.hat]}, ${tone.name} skin colour`);
    preview.innerHTML = `<path fill="#352e3a" d="M10 80h44v4H10z"/><path fill="${skin.pants}" d="M22 59h9v18h-9zm11 0h9v18h-9z"/><path fill="${skin.shoes}" d="M20 74h11v5H20zm13 0h11v5H33z"/><path fill="${skin.shirt}" d="M21 41h22v21H21zM13 42h8v15h-8zm30 0h8v15h-8z"/><path fill="${tone.color}" d="M13 56h8v8h-8zm30 0h8v8h-8zM22 23h20v18H22z"/><path fill="${skin.hair}" d="M22 23h20v5H22z"/><path fill="#ffffff" d="M25 31h5v3h-5zm10 0h5v3h-5z"/><path fill="#3a2a1a" d="M27 31h3v3h-3zm8 0h3v3h-3zM29 37h6v2h-6z"/>${hats[appearance.hat]}`;
  };
  const input = overlay.querySelector<HTMLInputElement>("#player-name")!;
  if (!allowName) { input.closest(".player-name-row")!.setAttribute("hidden", ""); overlay.querySelector(".player-name-label")!.setAttribute("hidden", ""); }
  input.value = appearance.name ?? "YOU";
  const commit = () => {
    const saved = saveAppearance(appearance);
    render(); onChange();
    overlay.querySelector<HTMLElement>("#appearance-status")!.textContent = saved ? "Look saved" : "Applied for this visit";
  };
  input.addEventListener("input", () => { appearance.name = input.value.trim().slice(0,24) || "YOU"; commit(); });
  render();
  overlay.addEventListener("click", e => {
    const button = (e.target as Element).closest<HTMLButtonElement>("button");
    if (!button) return;
    const key = button.dataset.cycle as "base" | "hat" | "cape" | undefined;
    if (key) {
      const count = key === "base" ? SKINS.length : key === "hat" ? HAT_STYLES.length : CAPES.length;
      appearance[key] = ((appearance[key] ?? 0) + Number(button.dataset.step) + count) % count;
    } else if (button.dataset.tone !== undefined) appearance.tone = Number(button.dataset.tone);
    else if (button.id === "random-name") {
      const names = ["Ember Fox", "Frost Owl", "Moss Knight", "Copper Comet", "Amber Wolf", "Snow Sparrow"].filter(name => name !== input.value);
      appearance.name = names[Math.floor(Math.random() * names.length)];
      input.value = appearance.name;
    } else if (button.id === "surprise-look") {
      appearance = {...appearance, base:Math.floor(Math.random()*SKINS.length), hat:Math.floor(Math.random()*HAT_STYLES.length), cape:Math.floor(Math.random()*CAPES.length), tone:Math.floor(Math.random()*SKIN_TONES.length)};
    } else return;
    commit();
  });
}
