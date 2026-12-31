// Réglages › Comptes (forme de Designer, 28/12) : une carte par service, toujours à la même place, connecté ou non.
// Le bouton nomme le service ; un compte tient sur une ligne : son adresse, son forfait, ses deux jauges, son geste.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type { AccountState, ProviderId, Usage } from "../../../../packages/protocol/src/index.ts";
import { AVEC, bloqueDit, cibleConnexion, epuise, estCePoste, jaugesCompte, nomCompte, nomNouveauCompte, plusieursComptes, profilsDe, type JaugeCompte, NOMS_TEINTES, teinteRang } from "../lib/comptes.ts";
import { alerteAcces, carteGithub } from "../lib/github.ts";
import { usePick, useStore, type AccountProfileItem, type ImportPreview } from "../lib/store.ts";
import { QuestionCompte } from "./ChoixCompte.tsx";
import { RondCompte } from "./CompteAgent.tsx";
import { Marque, NOM, type Service } from "./Marque.tsx";
import { D, M, Trait } from "./Pictos.tsx";

const DISCRET = "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50 max-md:min-h-10 max-md:text-sm";
const PLEIN = "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-ink px-4 py-1.5 text-[13px] font-medium text-bg hover:opacity-90 disabled:opacity-50 max-md:min-h-10 max-md:text-sm";
const LIEN = "whitespace-nowrap text-[13px] text-muted hover:text-ink disabled:opacity-50 max-md:py-1 max-md:text-sm";
/** Sous l'en-tête d'une carte, tout s'aligne sous le nom du service ; au téléphone, sur le bord. */
const DEDANS = "border-t border-line py-3 pr-4 pl-12 max-md:px-3.5";
const CINQ_MIN = 5 * 60_000;

const AIDE: Record<ProviderId, string> = { claude: "https://code.claude.com/docs/en/setup", antigravity: "https://antigravity.google/download", opencode: "https://opencode.ai/docs" };

function Carte({ service, etat, mot, detail, geste, children }: { service: Service; etat: "" | "ok" | "cours" | "non"; mot?: string; detail?: ReactNode; geste?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={NOM[service]} data-service={service} className="flex flex-col rounded-xl border border-line bg-raised">
      <header className="flex min-h-14 items-center gap-3 px-4 py-3 max-md:flex-wrap max-md:px-3.5">
        <Marque service={service} size={20} />
        <div className="min-w-0 flex-1 max-md:basis-40">
          <h4 className="flex flex-wrap items-center gap-x-2.5 text-[15px] font-semibold">
            {NOM[service]}
            {mot && (
              <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-normal ${etat === "cours" ? "text-accent-text" : "text-muted"}`}>
                {etat === "ok" && <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-ok" />}
                {mot}
              </span>
            )}
          </h4>
          {detail && <p className="text-[13px] text-muted">{detail}</p>}
        </div>
        {geste}
      </header>
      {children}
    </section>
  );
}

/** Une seule grille pour toutes les jauges d'un compte : une limite par modèle s'aligne sous « Session ». */
const JAUGES = "grid w-full grid-cols-2 gap-x-5 gap-y-2 md:max-w-[360px]";

const TON = { bad: "bg-bad", accent: "bg-accent", live: "bg-live" } as const;

function Jauge({ j }: { j: JaugeCompte }) {
  return (
    <div className="min-w-0 text-xs">
      <div className="flex justify-between gap-2">
        <span className="truncate text-muted">{j.nom}</span>
        <span className="font-medium tabular-nums">{j.pct} %</span>
      </div>
      <div className="mt-1 mb-0.5 h-[5px] overflow-hidden rounded-full bg-line" role="progressbar" aria-label={j.nom} aria-valuemin={0} aria-valuemax={100} aria-valuenow={j.pct}>
        <div className={`h-full rounded-full ${TON[j.ton]}`} style={{ width: `${j.pct}%` }} />
      </div>
      <div className="min-h-4 text-muted">{j.pied}</div>
    </div>
  );
}

/** Un compte connecté : adresse et forfait, jauges, geste. Les limites par modèle se déplient d'un clic sur les jauges. */
function LigneCompte({ p, s, usage, plusieurs, actif, conseille, onFait }: { p: AccountProfileItem; s: AccountState; usage: Usage | null; plusieurs: boolean; actif: boolean; conseille: boolean; onFait: () => void }) {
  const { profileAccount, loadAccountProfiles, renommerCompte, colorerCompte, sessions } = usePick("profileAccount", "loadAccountProfiles", "renommerCompte", "colorerCompte", "sessions");
  const [couleurs, setCouleurs] = useState(false);
  const [demande, setDemande] = useState(false);
  const [bascule, setBascule] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const { principales, autres } = jaugesCompte(usage, Date.now());
  // Une limite par modèle presque pleine ne se cache pas : elle est dépliée d'office.
  const [voir, setVoir] = useState<boolean | null>(null);
  const ouvert = voir ?? autres.some((j) => j.pct >= 75);
  const nom = p.nom ?? s.email ?? p.label;
  const [nommer, setNommer] = useState<string | null>(null);
  const garderNom = () => {
    if (nommer !== null && nommer.trim() !== (p.nom ?? "")) void renommerCompte(p.id, nommer).then(setErreur);
    setNommer(null);
  };
  const enCours = actif ? Object.values(sessions).filter((x) => !x.archived && x.provider === p.provider && x.status === "running").length : 0;
  const geste = async (f: () => Promise<string | null>) => {
    setBusy(true);
    const e = await f();
    setErreur(e);
    setBusy(false);
    if (!e) onFait();
  };
  const deconnecter = () =>
    geste(async () => {
      const e = await profileAccount(p.id, "logout");
      setDemande(false);
      if (!e) await loadAccountProfiles();
      return e;
    });
  return (
    <div data-compte={p.id} className={DEDANS}>
      <div className="grid items-center gap-x-6 gap-y-3 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)_144px] max-md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 text-[13px]">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {p.provider === "claude" && plusieurs && (
              <button type="button" aria-label={`Couleur du compte ${nom}`} title="Changer la couleur" aria-expanded={couleurs} onClick={() => setCouleurs(!couleurs)} className="grid h-7 w-5 shrink-0 place-items-center rounded-md hover:bg-hover pointer-coarse:h-11 pointer-coarse:w-9">
                <RondCompte id={p.id} />
              </button>
            )}
            {nommer === null ? (
              <>
                <span className="min-w-0 truncate" title={nom}>
                  {nom}
                </span>
                {p.provider === "claude" && (
                  <button type="button" aria-label={`Renommer le compte ${nom}`} title="Le nom montré à côté de chaque agent" onClick={() => setNommer(p.nom ?? nomCompte(p))} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11">
                    <Trait d={M.renommer} taille={13} />
                  </button>
                )}
              </>
            ) : (
              <input autoFocus value={nommer} maxLength={40} aria-label="Nom du compte" placeholder={s.email ?? p.label} onChange={(e) => setNommer(e.target.value)} onBlur={garderNom} onKeyDown={(e) => (e.key === "Enter" ? garderNom() : e.key === "Escape" && (e.stopPropagation(), setNommer(null)))} className="w-full min-w-0 rounded-lg border border-line bg-raised px-2 py-1 text-sm" />
            )}
          </div>
          {couleurs && (
            <div role="group" aria-label={`Couleur du compte ${nom}`} className="flex flex-wrap items-center gap-1 py-1">
              {NOMS_TEINTES.map((n, i) => (
                <button key={n} type="button" aria-label={n} title={n} aria-pressed={p.teinte === i + 1} onClick={() => void colorerCompte(p.id, i + 1).then(setErreur)} className={`grid h-7 w-7 place-items-center rounded-full border pointer-coarse:h-11 pointer-coarse:w-11 ${p.teinte === i + 1 ? "border-ink" : "border-transparent hover:bg-hover"}`}>
                  <span aria-hidden className="h-3.5 w-3.5 rounded-full" style={{ background: teinteRang(i) }} />
                </button>
              ))}
              {p.teinte && (
                <button type="button" onClick={() => void colorerCompte(p.id, null).then(setErreur)} className={LIEN}>
                  Automatique
                </button>
              )}
            </div>
          )}
          <div className="truncate text-muted first-letter:uppercase">{[usage?.plan ?? s.method, p.nom && s.email].filter(Boolean).join(" · ")}</div>
          {bloqueDit(usage, Date.now()) && <div data-bloque className="font-medium text-bad">{bloqueDit(usage, Date.now())}</div>}
        </div>
        <div className={`min-w-0 max-md:order-3 max-md:col-span-2 ${principales.length || (usage && !usage.available) ? "" : "max-md:hidden"}`}>
          {principales.length > 0 ? (
            <button
              type="button"
              disabled={!autres.length}
              onClick={() => setVoir(!ouvert)}
              aria-expanded={autres.length ? ouvert : undefined}
              title={autres.length ? (ouvert ? "Replier les limites par modèle" : autres.map((j) => `${j.nom} : ${j.pct} %`).join("\n")) : undefined}
              className={JAUGES + " text-left"}
            >
              {principales.map((j) => (
                <Jauge key={j.nom} j={j} />
              ))}
            </button>
          ) : (
            usage && !usage.available && <p className="text-xs text-muted">{usage.reason}</p>
          )}
          {ouvert && autres.length > 0 && (
            <div className={JAUGES + " mt-2"}>
              {autres.map((j) => (
                <Jauge key={j.nom} j={j} />
              ))}
            </div>
          )}
        </div>
        <div className={`flex items-end gap-1.5 md:flex-col ${!actif || plusieurs ? "max-md:order-4 max-md:col-span-2 max-md:flex-row-reverse max-md:items-center max-md:justify-between" : "max-md:self-start"}`}>
          {!actif && !bascule && (
            <button type="button" disabled={busy} onClick={() => (setDemande(false), setBascule(true))} className={conseille ? PLEIN : DISCRET}>
              Utiliser ce compte
            </button>
          )}
          {plusieurs && actif && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap py-[7px] text-[13px] max-md:min-h-10 max-md:text-sm">
              <Trait d={D.ok} trait={2.1} className="text-live" />
              Compte utilisé
            </span>
          )}
          {!demande && (
            <button type="button" data-deconnecter disabled={busy} onClick={() => (setBascule(false), setDemande(true))} className={LIEN + " max-md:mr-auto"}>
              Se déconnecter
            </button>
          )}
        </div>
      </div>
      {bascule && !actif && <QuestionCompte p={p} onFini={() => setBascule(false)} />}
      {demande && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <span className="min-w-[min(100%,16rem)] flex-1">
            Se déconnecter de {nom} ?{p.id.endsWith("-default") && " Le terminal aussi."}
            {enCours > 0 && ` ${enCours} session${enCours > 1 ? "s" : ""} en cours s'en ${enCours > 1 ? "servent" : "sert"}.`}
          </span>
          <button type="button" disabled={busy} onClick={() => void deconnecter()} className={DISCRET + " text-bad"}>
            {busy ? "Déconnexion…" : "Se déconnecter"}
          </button>
          <button type="button" disabled={busy} onClick={() => setDemande(false)} className={LIEN}>
            Annuler
          </button>
        </div>
      )}
      {erreur && <p className="mt-2 text-[13px] text-bad [overflow-wrap:anywhere]">{erreur}</p>}
    </div>
  );
}

/** Une connexion en cours : la page à ouvrir, le code à comparer ou à coller, et de quoi renoncer. `large` : toute la place de la carte. */
export function Connexion({ id, s, ajout, onAnnule, large = false }: { id: string; s: AccountState; ajout: boolean; onAnnule: () => void; large?: boolean }) {
  const { profileAccount, activeHostId, remoteHosts } = usePick("profileAccount", "activeHostId", "remoteHosts");
  // Le premier lancement et l'accueil derrière lui montrent la même connexion : chacune son champ.
  const champ = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const l = s.login!;
  const choisir = ajout ? " Choisis le compte à ajouter." : "";
  // Claude et Antigravity ouvrent la page eux-mêmes sur la machine du service ; OpenCode ne fait que la donner.
  const ouverte = s.provider !== "opencode";
  // Elle s'ouvre sur la machine du service : « ton navigateur » n'est vrai que là, et jamais au téléphone.
  const hote = activeHostId ? (remoteHosts.find((h) => h.id === activeHostId)?.name ?? null) : null;
  const surPlace = !activeHostId && estCePoste(location.hostname);
  const valider = async () => {
    setBusy(true);
    setErreur(await profileAccount(id, "code", code));
    setCode("");
    setBusy(false);
  };
  const lien = (texte: string, style: string) => (
    <a href={l.url!} target="_blank" rel="noopener noreferrer" className={style}>
      {texte}
    </a>
  );
  return (
    <div data-connexion={s.provider} className={(large ? "" : DEDANS) + " text-sm"}>
      {!l.url && s.provider === "opencode" ? (
        <p>OpenCode prépare sa page de connexion…</p>
      ) : l.code ? (
        <>
          <p>Ouvre la page de connexion et vérifie qu'elle montre ce code :</p>
          <p className="my-1 text-2xl font-semibold tracking-[0.06em] tabular-nums">{l.code}</p>
          <p className="text-[13px] text-muted">HUD continue tout seul dès que tu as validé là-bas.</p>
        </>
      ) : (
        <p>
          {ouverte ? (
            <>
              {surPlace && <span className="max-md:hidden">La page de connexion s'est ouverte dans ton navigateur.{choisir}</span>}
              <span className={surPlace ? "md:hidden" : ""}>{l.url ? `Ouvre la page de connexion.${choisir}` : `La page de connexion s'est ouverte sur ${hote ?? "ton ordinateur"}. Termine là-bas.`}</span>
            </>
          ) : (
            "Ouvre la page de connexion."
          )}
        </p>
      )}
      {l.acceptsCode && (
        <form
          className="mt-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) void valider();
          }}
        >
          <label className="text-[13px] text-muted" htmlFor={champ}>
            Si elle te donne un code, colle-le ici :
          </label>
          <div className={`mt-1.5 flex gap-2 ${large ? "" : "max-w-[380px]"}`}>
            <input
              id={champ}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Code donné par la page"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-[13px] text-ink placeholder:text-muted max-md:text-base"
            />
            <button type="submit" disabled={busy || !code.trim()} className={DISCRET}>
              Valider
            </button>
          </div>
        </form>
      )}
      <div className="mt-3 flex items-center gap-4">
        {l.url &&
          (ouverte ? (
            <>
              {surPlace && lien("Rouvrir la page", DISCRET + " max-md:hidden")}
              {lien("Ouvrir la page", PLEIN + (surPlace ? " md:hidden" : ""))}
            </>
          ) : (
            lien("Ouvrir la page", PLEIN)
          ))}
        <button type="button" data-annuler onClick={onAnnule} className={LIEN}>
          Annuler
        </button>
      </div>
      {erreur && <p className="mt-2 text-[13px] text-bad">{erreur}</p>}
    </div>
  );
}

/** Après une connexion : les sessions de ce service déjà sur le poste, et absentes de HUD. Rien à reprendre, rien à l'écran. */
function Reprise({ service }: { service: ProviderId }) {
  const { importClaudeApp, listAntigravityImports, set } = usePick("importClaudeApp", "listAntigravityImports", "set");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (service === "claude") void importClaudeApp(true).then((r) => r.ok && setN((r.result as ImportPreview).nouvelles ?? 0));
    if (service === "antigravity") void listAntigravityImports().then((r) => r.ok && setN(r.conversations.filter((c) => !c.imported && !c.linkedTo).length));
  }, [service, importClaudeApp, listAntigravityImports]);
  if (!n || service === "opencode") return null;
  const s = n > 1 ? "s" : "";
  return (
    <div className={DEDANS + " flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]"}>
      <span className="min-w-[min(100%,14rem)] flex-1">
        {n} session{s} {NOM[service]} existe{n > 1 ? "nt" : ""} déjà sur ce poste.
      </span>
      <button type="button" onClick={() => set({ sheet: "import", importSource: service })} className={DISCRET}>
        {n > 1 ? "Les ajouter à HUD" : "L'ajouter à HUD"}
      </button>
      <button type="button" onClick={() => setN(0)} className={LIEN}>
        Non merci
      </button>
    </div>
  );
}

function CarteAgent({ service }: { service: ProviderId }) {
  const { accountProfiles, profileAccounts, loadProfileAccount, profileAccount, addAccountProfile, removeAccountProfile, probeAccountProfileUsage, loadAccountProfiles, loadUsage, usages, usage } = usePick("accountProfiles", "profileAccounts", "loadProfileAccount", "profileAccount", "addAccountProfile", "removeAccountProfile", "probeAccountProfileUsage", "loadAccountProfiles", "loadUsage", "usages", "usage");
  const profils = profilsDe(service, accountProfiles?.profiles ?? []);
  const actif = accountProfiles?.active[service] ?? `${service}-default`;
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [vientDeSeConnecter, setVient] = useState(false);
  const cle = profils.map((p) => p.id).join(" ");

  useEffect(() => {
    for (const id of cle.split(" ")) if (id) void loadProfileAccount(id);
  }, [cle, loadProfileAccount]);

  const etat = (id: string) => profileAccounts[id];
  const enCours = profils.find((p) => etat(p.id)?.login?.status === "waiting");
  // La page validée, le service relit le compte : on le suit jusqu'à ce qu'il se dise connecté.
  const arrive = profils.find((p) => etat(p.id)?.login?.status === "done" && etat(p.id)?.connected !== true);
  const suivi = (enCours ?? arrive)?.id ?? null;
  useEffect(() => {
    if (!suivi) return;
    const t = setInterval(() => void loadProfileAccount(suivi), 1500);
    return () => {
      clearInterval(t);
      // Le suivi s'arrête : si c'est parce que le compte est là, sa consommation et ses sessions suivent.
      if (useStore.getState().profileAccounts[suivi]?.connected === true) {
        setVient(true);
        void loadAccountProfiles();
        void loadUsage(true);
      }
    };
  }, [suivi, loadProfileAccount, loadAccountProfiles, loadUsage]);

  // Un ajout qui échoue ne laisse pas de compte vide derrière lui : sa cause reste, sa ligne part.
  const rate = profils.find((p) => !p.id.endsWith("-default") && etat(p.id)?.login?.status === "failed" && etat(p.id)?.connected !== true);
  useEffect(() => {
    if (!rate) return;
    setErreur(useStore.getState().profileAccounts[rate.id]?.login?.message ?? "La connexion n'a pas abouti.");
    void removeAccountProfile(rate.id);
  }, [rate?.id, removeAccountProfile]);

  const connectes = profils.filter((p) => etat(p.id)?.connected === true);
  const consommation = useCallback(
    (id: string): Usage | null => (id === actif ? (service === "claude" ? (usages.claude ?? usage) : (usages[service] ?? null)) : (accountProfiles?.usages[id] ?? null)),
    [actif, service, usages, usage, accountProfiles],
  );
  // Les autres comptes se relèvent d'eux-mêmes, au plus toutes les cinq minutes : c'est ce qui dit vers lequel aller.
  const aRelever = connectes.filter((p) => p.id !== actif && Date.now() - (accountProfiles?.usages[p.id]?.checkedAt ?? 0) > CINQ_MIN).map((p) => p.id).join(" ");
  useEffect(() => {
    for (const id of aRelever.split(" ")) if (id) void probeAccountProfileUsage(id);
  }, [aRelever, probeAccountProfileUsage]);

  const connecter = async () => {
    setBusy(true);
    setErreur(null);
    let id = cibleConnexion(profils, profileAccounts);
    if (!id) {
      const r = await addAccountProfile({ provider: service, label: nomNouveauCompte(NOM[service], profils.map((p) => p.label)) });
      if (!r.ok) {
        setErreur(r.error);
        return setBusy(false);
      }
      id = r.id;
    }
    setErreur(await profileAccount(id, "login"));
    setBusy(false);
  };
  const annuler = async (id: string) => {
    setErreur(await profileAccount(id, "cancel"));
    if (!id.endsWith("-default")) await removeAccountProfile(id);
  };

  const principal = etat(profils[0]?.id ?? "");
  const nom = NOM[service];
  const plein = "max-md:min-h-11 max-md:w-full max-md:text-[15px]";
  const boutonConnecter = (
    <button type="button" data-connecter={service} disabled={busy} onClick={() => void connecter()} className={`${PLEIN} ${plein}`}>
      Se connecter à {nom}
    </button>
  );
  const echec = erreur ?? (!enCours && principal?.login?.status === "failed" && !principal.connected ? principal.login.message : null);
  const note = echec && (
    <p role="alert" className={DEDANS + " text-[13px] text-bad [overflow-wrap:anywhere]"}>
      {echec}
    </p>
  );

  if (!principal) return <Carte service={service} etat="" mot="Vérification…" />;
  if (!principal.installed)
    return (
      <Carte
        service={service}
        etat="non"
        mot="Pas installé sur ce poste"
        geste={
          <a href={AIDE[service]} target="_blank" rel="noopener noreferrer" className={`${DISCRET} ${plein}`}>
            Voir comment l'installer
          </a>
        }
      />
    );
  if (!connectes.length)
    return enCours ? (
      <Carte service={service} etat="cours" mot="Connexion en cours">
        <Connexion id={enCours.id} s={etat(enCours.id)!} ajout={false} onAnnule={() => void annuler(enCours.id)} />
      </Carte>
    ) : (
      <Carte service={service} etat="non" mot={arrive ? "Connexion en cours" : principal.connected === null ? "État inconnu" : "Non connecté"} detail={principal.connected === null && principal.detail ? principal.detail : AVEC[service]} geste={!arrive && boutonConnecter}>
        {note}
      </Carte>
    );

  const plusieurs = connectes.length > 1;
  const auBout = epuise(consommation(actif), Date.now());
  const ajout = plusieursComptes(service) && !enCours && !arrive;
  const boutonAjouter = (
    <button type="button" data-ajouter={service} disabled={busy} onClick={() => void connecter()} className={DISCRET + " max-md:hidden"}>
      <span aria-hidden>+</span> Ajouter un compte {nom}
    </button>
  );
  return (
    <Carte service={service} etat="ok" mot={plusieurs ? `${connectes.length} comptes connectés` : "Connecté"} geste={ajout && boutonAjouter}>
      {connectes.map((p) => (
        <LigneCompte key={p.id} p={p} s={etat(p.id)!} usage={consommation(p.id)} plusieurs={plusieurs} actif={p.id === actif} conseille={(auBout && !epuise(consommation(p.id), Date.now())) || etat(actif)?.connected === false} onFait={() => void loadUsage(true)} />
      ))}
      {enCours && <Connexion id={enCours.id} s={etat(enCours.id)!} ajout onAnnule={() => void annuler(enCours.id)} />}
      {!enCours && arrive && (
        <p role="status" className={DEDANS + " text-[13px] text-muted"}>
          Connexion reçue, vérification du compte…
        </p>
      )}
      {vientDeSeConnecter && <Reprise service={service} />}
      {note}
      {ajout && (
        <button type="button" disabled={busy} onClick={() => void connecter()} className="border-t border-line px-3.5 py-3 text-left text-sm text-accent-text disabled:opacity-50 md:hidden">
          <span aria-hidden>+</span> Ajouter un compte {nom}
        </button>
      )}
    </Carte>
  );
}

/** GitHub, pour la sauvegarde : relié une fois. Tout se fait dans la fenêtre d'envoi, sur le poste. */
export function CarteGithub() {
  const { sauvegardeEtat: etat, loadSauvegardeEtat, ouvrirEnvoi, suivreEnvoi } = usePick("sauvegardeEtat", "loadSauvegardeEtat", "ouvrirEnvoi", "suivreEnvoi");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    void loadSauvegardeEtat().then(() => suivreEnvoi());
  }, [loadSauvegardeEtat, suivreEnvoi]);
  const ouvrir = async () => {
    setOccupe(true);
    setErreur(null);
    setErreur(await ouvrirEnvoi());
    setOccupe(false);
  };
  const t = carteGithub(etat);
  const alerte = alerteAcces(etat);
  const adresse = "text-accent-text underline decoration-accent/50 underline-offset-2 hover:decoration-accent";
  return (
    <Carte
      service="github"
      etat={t.etat}
      mot={t.mot}
      detail={t.detail}
      geste={
        t.bouton && (
          <button type="button" data-connecter="github" disabled={occupe} onClick={() => void ouvrir()} className={t.etat === "cours" ? DISCRET : PLEIN}>
            {occupe ? "Ouverture…" : t.bouton}
          </button>
        )
      }
    >
      {etat?.relie && (
        <div className={DEDANS + " flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"}>
          <a href={`https://github.com/${etat.relie.app.owner}`} target="_blank" rel="noreferrer noopener" className={adresse}>
            {etat.relie.app.owner}
          </a>
          {etat.relie.depot && (
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              dépôt{" "}
              <a href={`https://github.com/${etat.relie.depot.full_name}`} target="_blank" rel="noreferrer noopener" className={`font-mono text-[0.92em] ${adresse}`}>
                {etat.relie.depot.full_name}
              </a>
            </span>
          )}
          {etat.relie.depot && (
            <a href={`https://github.com/apps/${etat.relie.app.slug}/installations/new`} target="_blank" rel="noreferrer noopener" className={DISCRET + " ml-auto"}>
              Changer de dépôt
            </a>
          )}
        </div>
      )}
      {(alerte || erreur) && (
        <p role="alert" className={DEDANS + " text-[13px] text-bad [overflow-wrap:anywhere]"}>
          {erreur ?? alerte}
        </p>
      )}
    </Carte>
  );
}

/** Sans aucun service connecté, l'accueil : les trois cartes à la place de la saisie, qui n'aurait personne à qui parler. */
export function AccueilConnexion() {
  return (
    <div data-accueil-connexion className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-8 max-md:px-4 max-md:py-4">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center">
        <h2 className="text-3xl font-semibold tracking-tight max-md:text-2xl">Bonjour.</h2>
        <p className="mt-2 mb-5 leading-relaxed text-muted">Connecte-toi pour commencer. Un seul service suffit pour que tes agents travaillent.</p>
        <div className="space-y-2.5">
          {SERVICES.map((s) => (
            <CarteAgent key={s} service={s} />
          ))}
        </div>
      </div>
    </div>
  );
}

const SERVICES: ProviderId[] = ["claude", "antigravity", "opencode"];

export function Comptes() {
  const { accountProfiles, profileAccounts, loadAccountProfiles, loadUsage } = usePick("accountProfiles", "profileAccounts", "loadAccountProfiles", "loadUsage");
  useEffect(() => {
    void loadAccountProfiles();
    // Un relevé de plus de cinq minutes se refait à l'ouverture.
    const { usages, usage } = useStore.getState();
    const vu = Math.min(...[usages.claude ?? usage, usages.antigravity, usages.opencode].map((u) => u?.checkedAt ?? 0));
    if (Date.now() - vu > CINQ_MIN) void loadUsage(true);
  }, [loadAccountProfiles, loadUsage]);
  const lus = Object.values(profileAccounts);
  const rien = Boolean(accountProfiles) && lus.length >= SERVICES.length && lus.every((s) => !s.connected);
  const titre = "px-1 pt-2 pb-2 text-[13px] font-medium text-muted";
  return (
    <div data-comptes>
      {rien && <p className="px-1 pb-2 text-[15px]">Un seul service suffit pour que tes agents travaillent.</p>}
      <h3 className={titre}>Pour faire travailler tes agents</h3>
      <div className="space-y-2.5">
        {SERVICES.map((s) => (
          <CarteAgent key={s} service={s} />
        ))}
      </div>
      <h3 className={titre + " pt-5"}>Pour sauvegarder ton atelier</h3>
      <CarteGithub />
    </div>
  );
}
