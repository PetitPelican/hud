(() => {
  // Le système du visiteur passe en bouton clair, l'autre reste à filet.
  const ua = (navigator.userAgent || "").toLowerCase();
  const isWin = ua.includes("win");
  const isMac = !isWin && ua.includes("mac");
  const heroMac = document.getElementById("hero-dl-mac");
  const heroWin = document.getElementById("hero-dl-win");
  const dlMac = document.getElementById("dl-mac");
  const dlWin = document.getElementById("dl-win");
  if (isMac && dlMac) dlMac.classList.add("conseille");
  if (isWin) {
    if (dlWin) dlWin.classList.add("conseille");
    if (heroWin && heroMac) {
      heroWin.className = "btn btn-clair";
      heroMac.className = "btn btn-sombre";
      heroWin.parentNode.insertBefore(heroWin, heroMac);
    }
  }

  // Accueil : les tubes ne s'allument que sous la souris (ou le doigt), dans un petit rayon.
  // Aucune animation sans geste : immobile, le logo reste éteint.
  const tubes = document.getElementById("tubes");
  const faisceau = document.getElementById("faisceau");
  if (tubes && faisceau) {
    const RAYON = 15;               // en unités du dessin (le mot fait 202 de large) : ~40 px à 560 px de large
    let cible = { x: -100, y: -100 }, pos = { x: -100, y: -100 }, r = 0, rCible = 0, enCours = false;
    const vb = tubes.viewBox.baseVal;
    const versDessin = (cx, cy) => {
      const b = tubes.getBoundingClientRect();
      return { x: vb.x + ((cx - b.left) / b.width) * vb.width, y: vb.y + ((cy - b.top) / b.height) * vb.height };
    };
    const pas = () => {
      pos.x += (cible.x - pos.x) * 0.22;
      pos.y += (cible.y - pos.y) * 0.22;
      r += (rCible - r) * 0.14;
      faisceau.setAttribute("cx", pos.x.toFixed(2));
      faisceau.setAttribute("cy", pos.y.toFixed(2));
      faisceau.setAttribute("r", Math.max(r, 0.01).toFixed(2));
      if (Math.abs(cible.x - pos.x) + Math.abs(cible.y - pos.y) + Math.abs(rCible - r) > 0.02) requestAnimationFrame(pas);
      else enCours = false;
    };
    const relancer = () => { if (!enCours) { enCours = true; requestAnimationFrame(pas); } };
    const suivre = (ev) => {
      const p = versDessin(ev.clientX, ev.clientY);
      if (r < 0.5) pos = { ...p };     // on rallume là où entre la souris, sans traîner depuis l'ancien point
      cible = p; rCible = RAYON; relancer();
    };
    const accueil = document.getElementById("accueil");
    accueil.addEventListener("pointermove", suivre);
    accueil.addEventListener("pointerdown", suivre);
    accueil.addEventListener("pointerleave", () => { rCible = 0; relancer(); });
    accueil.addEventListener("pointerup", (ev) => { if (ev.pointerType !== "mouse") { rCible = 0; relancer(); } });
  }

  // Les écrans sont composés à 1120 px, et à 400 px sur téléphone : sur une colonne plus étroite, on les réduit d'un bloc.
  const etroit = window.matchMedia("(max-width: 700px)");
  const cadres = [...document.querySelectorAll(".cadre")];
  const ajuster = () => cadres.forEach((c) => c.style.setProperty("--z", String(Math.min(1, c.clientWidth / (etroit.matches ? 400 : 1120)))));
  if ("ResizeObserver" in window) { const ro = new ResizeObserver(ajuster); cadres.forEach((c) => ro.observe(c)); }
  ajuster();

  // Onglets dessinés dans un écran (étapes de création, Mémoire / Gardes) : chacun montre son volet,
  // flèches gauche et droite au clavier.
  document.querySelectorAll("[data-onglets]").forEach((liste) => {
    const btns = [...liste.querySelectorAll("[data-vue]")];
    const app = liste.closest(".app");
    const suivant = app && app.querySelector("[data-suivant]");
    const numero = app && app.querySelector("[data-etape]");
    const montrer = (btn) => {
      const n = btns.indexOf(btn);
      btns.forEach((b, i) => {
        const on = b === btn;
        b.classList.toggle("on", on);
        b.classList.toggle("fait", i < n);
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        const vue = document.getElementById(`v-${b.dataset.vue}`);
        if (vue) { vue.classList.toggle("on", on); vue.setAttribute("aria-hidden", String(!on)); }
      });
      if (numero) numero.textContent = String(n + 1);
      if (suivant) suivant.firstChild.textContent = n === btns.length - 1 ? "Créer l'équipe" : "Suivant";
    };
    btns.forEach((btn, i) => {
      btn.addEventListener("click", () => montrer(btn));
      btn.addEventListener("keydown", (ev) => {
        const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        const next = btns[(i + d + btns.length) % btns.length];
        montrer(next); next.focus(); ev.preventDefault();
      });
    });
    if (suivant) suivant.addEventListener("click", () => {
      const n = btns.findIndex((b) => b.classList.contains("on"));
      montrer(btns[(n + 1) % btns.length]);
    });
    montrer(btns.find((b) => b.classList.contains("on")) || btns[0]);
  });

})();
