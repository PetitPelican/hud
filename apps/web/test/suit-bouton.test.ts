import assert from "node:assert/strict";
import { test } from "node:test";
import { suivreBouton } from "../src/lib/suit-bouton.ts";

test("le fil qui défile ne touche pas au menu ; le bouton qui bouge, si", () => {
  const page = new EventTarget();
  let top = 800;
  let bouges = 0;
  const lacher = suivreBouton(() => ({ getBoundingClientRect: () => ({ left: 500, top }) }), () => bouges++, page);
  for (let i = 0; i < 20; i++) page.dispatchEvent(new Event("scroll"));
  assert.equal(bouges, 0);
  top = 760;
  page.dispatchEvent(new Event("scroll"));
  page.dispatchEvent(new Event("scroll"));
  assert.equal(bouges, 1, "dit une fois par déplacement");
  lacher();
  top = 700;
  page.dispatchEvent(new Event("scroll"));
  assert.equal(bouges, 1);
});

test("un bouton disparu le dit", () => {
  const page = new EventTarget();
  let la = true;
  let bouges = 0;
  suivreBouton(() => (la ? { getBoundingClientRect: () => ({ left: 1, top: 1 }) } : null), () => bouges++, page);
  la = false;
  page.dispatchEvent(new Event("scroll"));
  assert.equal(bouges, 1);
});
