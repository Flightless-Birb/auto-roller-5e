import { MODULE_ID } from "./constants.mjs";

const BUTTON_CLASS = `${MODULE_ID}-browser-button`;

// Adds a full-width button to the bottom of one of the character sheet's tabs. Sheet
// parts re-render individually, replacing the tab's element each time, so this is meant
// to be called on every render; it only adds the button when it's missing.
export function addTabButton(element, { tab, id, icon, label, onClick }) {
  const section = element.querySelector(`section.tab[data-tab="${tab}"]`);
  if (!section || section.querySelector(`.${BUTTON_CLASS}[data-button-id="${id}"]`)) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = BUTTON_CLASS;
  button.dataset.buttonId = id;

  const iconElement = document.createElement("i");
  iconElement.className = icon;
  iconElement.inert = true;
  button.append(iconElement, ` ${game.i18n.localize(label)}`);

  button.addEventListener("click", (event) => {
    event.preventDefault();
    onClick(event);
  });
  section.append(button);
}
