import { Store } from "./state";

export const LOOKS = { auto: "Same as my device", light: "Light", dark: "Dark" };
export type Look = keyof typeof LOOKS;

const kept = localStorage.getItem("look");
export const look = new Store<Look>(kept === "light" || kept === "dark" ? kept : "auto");

export function applyLook() {
  const choice = look.get();
  document.documentElement.style.colorScheme = choice === "auto" ? "" : choice;
}

export function setLook(choice: Look) {
  localStorage.setItem("look", choice);
  look.set(choice);
  applyLook();
}
