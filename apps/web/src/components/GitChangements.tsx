// La moitié haute de l'onglet Git : le message, le bouton du commit, et les fichiers changés, cochés ou non.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CommitDetail, DepotEcran, FichierDepot } from "../../../../packages/protocol/src/depot.ts";
import { cocher, commit, demander, detailCote, detailFichier, ecrireMessage, useDepot } from "../lib/depot.ts";
import { age, arbre, coche, coches, diffDe, groupes, LETTRES, s, type Groupe } from "../lib/depot-vue.ts";
import { keep, pref } from "../lib/store.ts";
import { MoreMenu } from "./Menu.tsx";
import { jeter, menuCommit, menuCote, menuFichier, ouvrirFichier, type Contexte } from "./GitMenus.tsx";
import { Outil, Picto, TypeFichier } from "./GitPictos.tsx";

/** Ce qui empêche tout commit dans ce dépôt, en clair. */
export const empechement = (d: DepotEcran): string | null =>
  !d.branche ? "Aucune branche : un commit ne serait rattaché à rien." : d.enCours ? `Une opération (${d.enCours}) est en cours dans ce dépôt.` : !d.identite ? "Ce dépôt ne dit pas qui signe : règle user.name et user.email." : null;

/** La flèche accolée au bouton plein : les autres façons de faire un commit. */
export const Autres = ({ c }: { c: Contexte }) => {
  const items = c.depot.travail || empechement(c.depot) ? [] : menuCommit(c);
  return items.some((x) => !x.disabled) ? <MoreMenu items={items} label="Autres façons de faire un commit" className="gfl grid" bouton={<Picto nom="bas" t={14} />} /> : null;
};

/** Le message et le bouton. `c` : dans l'onglet, avec la flèche ; `attend` : rien n'est coché mais des commits attendent, le bouton plein est le leur. */
export function Saisie({ id, depot, c, attend = false, apres }: { id: string; depot: DepotEcran; c?: Contexte; attend?: boolean; apres?: () => void }) {
  const choix = useDepot((x) => x.choix[id]);
  const message = useDepot((x) => x.messages[id] ?? "");
  const occupe = useDepot((x) => x.occupe[id]);
  const lecture = useDepot((x) => x.lecture[id]);
  const pris = coches(depot.fichiers, choix);
  const n = pris.length;
  const empeche = empechement(depot);
  const pret = Boolean(n && message.trim() && !depot.travail && !occupe && !empeche);
  const envoyer = () => void (pret && commit(id).then((ok) => ok && apres?.()));
  const zone = useRef<HTMLTextAreaElement>(null);
  // La zone grandit avec le message, jusqu'à six lignes.
  useEffect(() => {
    const z = zone.current;
    if (!z) return;
    z.style.height = "auto";
    z.style.height = `${Math.min(z.scrollHeight + 2, 140)}px`;
  }, [message]);
  return (
    <form
      className="gsa"
      onSubmit={(e) => {
        e.preventDefault();
        envoyer();
      }}
    >
      <div className="gxb">
        <textarea
          ref={zone}
          className="gx"
          rows={1}
          aria-label="Message du commit"
          placeholder={`Message (Ctrl+Entrée : commit sur ${depot.branche ?? "…"})`}
          value={message}
          onChange={(e) => ecrireMessage(id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            envoyer();
          }}
        />
        {c && n > 0 && <Outil nom="etincelle" label="Demander un message à l'agent" faire={() => demander(id, `Propose un message de commit pour ${n === 1 ? "ce fichier" : `ces ${n} fichiers`}, en une ligne qui dit ce que ça apporte, sans faire le commit :\n${pris.slice(0, 40).join("\n")}${n > 40 ? `\net ${n - 40} autres` : ""}`)} />}
      </div>
      {empeche && depot.fichiers.length > 0 && <p className="gi mal">{empeche}</p>}
      {!n && depot.fichiers.length > 0 && !empeche && <p className="gi">Coche des fichiers pour faire un commit.</p>}
      {(n > 0 || !attend) && <div className="gbt">
        <button type="submit" className={`gd plein ${n ? "fort" : ""}`} disabled={!pret} title={depot.travail ? "Attend la fin du tour de l'agent" : !n ? "Coche au moins un fichier" : !message.trim() ? "Écris un message" : undefined}>
          <Picto nom="commit" />
          {lecture ? "Lecture du dépôt…" : n > 1 ? `Commit de ${n} fichiers` : n ? "Commit d'un fichier" : "Commit"}
        </button>
        {c && <Autres c={c} />}
      </div>}
    </form>
  );
}

/** Une case à trois états : tout, rien, une partie. */
const Case = ({ etat, label, faire, disabled }: { etat: boolean | "mixed"; label: string; faire: () => void; disabled?: boolean }) => (
  <button type="button" className="gk" role="checkbox" aria-checked={etat} aria-label={label} disabled={disabled} onClick={faire}>
    <i>
      <Picto nom={etat === "mixed" ? "moitie" : "ok"} t={11} />
    </i>
  </button>
);

export const Lignes = ({ l }: { l: string[] }) =>
  l.length ? (
    <pre>
      {l.map((x, i) => (
        <div key={i} className={x.startsWith("+") ? "diff-add" : x.startsWith("-") ? "diff-del" : ""}>
          {x || " "}
        </div>
      ))}
    </pre>
  ) : (
    <p>Rien à montrer pour ce fichier (binaire, ou différence trop longue).</p>
  );

/** Une lecture faite au dépliage, refaite quand `cle` change ; `null` tant qu'elle n'est pas là. */
export function useDetail(cle: string, lire: () => Promise<CommitDetail>): CommitDetail | string | null {
  const [lu, setLu] = useState<CommitDetail | string | null>(null);
  useEffect(() => {
    let perime = false;
    lire().then(
      (d) => !perime && setLu(d),
      (e: Error) => !perime && setLu(e.message),
    );
    return () => {
      perime = true;
    };
  }, [cle]);
  return lu;
}

function DiffFichier({ id, f }: { id: string; f: FichierDepot }) {
  const lu = useDetail(`${id} ${f.path} ${f.plus} ${f.moins}`, () => detailFichier(id, f.path));
  return <div className="gv seul">{lu === null ? <p>Lecture…</p> : typeof lu === "string" ? <p className="mal">{lu}</p> : <Lignes l={diffDe(lu.diff, f.path)} />}</div>;
}

/** Les fichiers d'un commit ou d'un travail de côté ; chacun déplie ses lignes. */
export function DetailFichiers({ lu }: { lu: CommitDetail | string | null }) {
  const [vu, setVu] = useState<string | null>(null);
  if (lu === null) return <p>Lecture…</p>;
  if (typeof lu === "string") return <p className="mal">{lu}</p>;
  if (!lu.fichiers.length) return <p>Aucune différence.</p>;
  return lu.fichiers.map((f) => (
    <div key={f.path}>
      <button type="button" aria-expanded={vu === f.path} title={`Voir ce qui change dans ${f.path}`} onClick={() => setVu(vu === f.path ? null : f.path)}>
        <TypeFichier path={f.path} />
        <span className="chemin">{f.path}</span>
        <span className="d">
          {f.plus ? <span className="p">+{f.plus}</span> : null}
          {f.moins ? <span className="m">−{f.moins}</span> : null}
        </span>
      </button>
      {vu === f.path && <Lignes l={diffDe(lu.diff, f.path)} />}
    </div>
  ));
}

type PropsLigne = { id: string; f: FichierDepot; pris: boolean; niveau: number; court: boolean; ouvert: boolean; voir: (path: string) => void; ctx?: React.RefObject<Contexte> };

/** Le clic droit ouvre le même menu que les trois points de la ligne. */
export const clicDroit = (e: React.MouseEvent<HTMLElement>) => {
  const b = e.currentTarget.querySelector<HTMLElement>("[aria-haspopup=menu]");
  if (!b) return;
  e.preventDefault();
  if (b.getAttribute("aria-expanded") !== "true") b.click();
};

const Ligne = memo(function Ligne({ id, f, pris, niveau, court, ouvert, voir, ctx }: PropsLigne) {
  const i = f.path.lastIndexOf("/");
  const [lettre, dit] = LETTRES[f.etat];
  return (
    <>
      <div className={`gf ${pris ? "" : "off"}`} style={niveau ? { paddingLeft: niveau * 14 } : undefined} onContextMenu={ctx ? clicDroit : undefined}>
        <Case etat={pris} label={`Prendre ${f.path}`} disabled={f.etat === "conflit"} faire={() => cocher(id, f.path, !pris)} />
        <button type="button" className={`nom ${f.etat === "supprimé" ? "sup" : ""}`} aria-expanded={ctx ? ouvert : undefined} title={`${f.path}, ${dit}${f.orig ? `, ancien nom ${f.orig}` : ""}`} onClick={() => voir(f.path)}>
          <TypeFichier path={f.path} />
          <b>{f.path.slice(i + 1)}</b>
          <em>{court ? "" : f.path.slice(0, Math.max(0, i))}</em>
          <span className="d">
            {f.secret && <span className="e" title="Son nom est celui d'un fichier de secrets : jamais coché d'office">secret possible</span>}
            {f.plus ? <span className="p">+{f.plus}</span> : null}
            {f.moins ? <span className="m">−{f.moins}</span> : null}
          </span>
        </button>
        {ctx && (
          <span className="ga">
            {f.etat !== "supprimé" && <Outil nom="ouvrir" label={`Ouvrir ${f.path}`} faire={() => ouvrirFichier(ctx.current!, f.path)} />}
            {f.etat !== "conflit" && <Outil nom="jeter" label={`Jeter les changements de ${f.path}`} disabled={ctx.current!.depot.travail} faire={() => jeter(ctx.current!, [f])} />}
            <Menu label={`Gestes sur ${f.path}`} items={() => menuFichier(ctx.current!, f)} />
          </span>
        )}
        <span className={`gle l${lettre === "!" ? "x" : lettre}`} title={dit}>
          <span aria-hidden>{lettre}</span>
          <span className="sr-only">{dit}</span>
        </span>
      </div>
      {ouvert && <DiffFichier id={id} f={f} />}
    </>
  );
});

/** Les trois points d'une ligne ; ses entrées ne se calculent qu'à l'approche. */
export function Menu({ label, items }: { label: string; items: () => ReturnType<typeof menuFichier> }) {
  return <MoreMenu items={items()} label={label} className="go1 grid" />;
}

/** Au-delà, un groupe attend qu'on demande la suite : des milliers de lignes ralentiraient tout l'écran. */
const MONTRES = 200;

function GroupeFichiers({ id, g, seul, choix, enArbre, ouvert, voir, ctx }: { id: string; g: Groupe; seul: boolean; choix: Record<string, boolean> | undefined; enArbre: boolean; ouvert: string | null; voir: (path: string) => void; ctx?: React.RefObject<Contexte> }) {
  const [plie, setPlie] = useState(() => pref<string[]>("git.plies", []).includes(g.cle));
  const [dossiers, setDossiers] = useState<ReadonlySet<string>>(new Set());
  const [montres, setMontres] = useState(MONTRES);
  const lignes = useMemo(() => (enArbre ? arbre(g.fichiers, dossiers) : g.fichiers.map((fichier) => ({ fichier, niveau: 0 }))), [enArbre, g.fichiers, dossiers]);
  const n = g.fichiers.filter((f) => coche(f, choix)).length;
  const basculer = () => {
    const autres = pref<string[]>("git.plies", []).filter((x) => x !== g.cle);
    keep("git.plies", plie ? autres : [...autres, g.cle]);
    setPlie(!plie);
  };
  return (
    <section aria-label={g.titre}>
      <div className="gg">
        <Case etat={n === 0 ? false : n === g.fichiers.length ? true : "mixed"} label={`Tout prendre : ${g.titre}`} disabled={g.cle === "conflit"} faire={() => cocher(id, g.fichiers.map((f) => f.path), n !== g.fichiers.length)} />
        <button type="button" className="gt1" aria-expanded={!plie} onClick={basculer}>
          <Picto nom="chevron" t={12} />
          {g.titre}
        </button>
        {!seul && <span className="gn1">{g.fichiers.length}</span>}
      </div>
      {!plie &&
        lignes.slice(0, montres).map((l) =>
          "fichier" in l ? (
            <Ligne key={l.fichier.path} id={id} f={l.fichier} pris={coche(l.fichier, choix)} niveau={l.niveau} court={enArbre} ouvert={ouvert === l.fichier.path} voir={voir} ctx={ctx} />
          ) : (
            <button key={l.dossier + "/"} type="button" className="gdo" style={{ paddingLeft: 34 + l.niveau * 14 }} aria-expanded={!dossiers.has(l.dossier)} title={l.dossier} onClick={() => setDossiers((d) => (d.has(l.dossier) ? new Set([...d].filter((x) => x !== l.dossier)) : new Set([...d, l.dossier])))}>
              <Picto nom="chevron" t={12} />
              <span>{l.nom}</span>
            </button>
          ),
        )}
      {!plie && lignes.length > montres && (
        <button type="button" className="gplus" onClick={() => setMontres(montres + MONTRES * 5)}>
          Voir la suite ({lignes.length - montres} de plus)
        </button>
      )}
    </section>
  );
}

/** Les fichiers changés, par groupe. `ctx` : avec leurs gestes ; sans lui, la liste ne sert qu'à cocher. */
export function Fichiers({ id, depot, enArbre = false, ouvert = null, voir, ctx }: { id: string; depot: DepotEcran; enArbre?: boolean; ouvert?: string | null; voir: (path: string) => void; ctx?: React.RefObject<Contexte> }) {
  const choix = useDepot((x) => x.choix[id]);
  const g = useMemo(() => groupes(depot.fichiers), [depot.fichiers]);
  return g.map((x) => <GroupeFichiers key={x.cle} id={id} g={x} seul={g.length === 1} choix={choix} enArbre={enArbre} ouvert={ouvert} voir={voir} ctx={ctx} />);
}

/** Le travail mis de côté, à reprendre ou à oublier. */
export function MisDeCote({ c, ouvert, voir }: { c: Contexte; ouvert: string | null; voir: (sha: string) => void }) {
  const remises = c.depot.remises ?? [];
  if (!remises.length) return null;
  return (
    <section aria-label="Mis de côté">
      <div className="gg">
        <span className="gk">
          <Picto nom="cote" t={15} />
        </span>
        <h3 className="gt1">Mis de côté</h3>
        <span className="gn1">{remises.length}</span>
      </div>
      {remises.map((r) => (
        <div key={r.sha}>
          <div className="gf" onContextMenu={clicDroit}>
            <button type="button" className="nom libre" aria-expanded={ouvert === r.sha} title={r.texte} onClick={() => voir(r.sha)}>
              <b>{r.texte}</b>
              <em />
              <span className="d">
                <span className="e">{age(r.quand)}</span>
              </span>
            </button>
            <span className="ga">
              <Menu label={`Gestes sur « ${r.texte} »`} items={() => menuCote(c, r)} />
            </span>
          </div>
          {ouvert === r.sha && <DetailCote id={c.id} sha={r.sha} />}
        </div>
      ))}
    </section>
  );
}

function DetailCote({ id, sha }: { id: string; sha: string }) {
  const lu = useDetail(`${id} ${sha}`, () => detailCote(id, sha));
  return (
    <div className="gv seul">
      <DetailFichiers lu={lu} />
    </div>
  );
}

/** Une partie de l'onglet : son titre la plie, ses outils restent à droite. `plie` : ce qu'elle dit encore, fermée. */
export function Partie({ titre, compte, plie, ouverte, basculer, outils, part, children }: { titre: string; compte?: number; plie?: string; ouverte: boolean; basculer: () => void; outils: ReactNode; part: number; children: ReactNode }) {
  return (
    <section className="gs" aria-label={titre} style={ouverte ? { flex: `${part} 1 0` } : undefined}>
      <div className="gsh">
        <button type="button" className="gst" aria-expanded={ouverte} onClick={basculer}>
          <Picto nom="chevron" t={13} />
          <h2>{titre}</h2>
        </button>
        {compte ? <span className="gn1">{compte}</span> : null}
        {ouverte ? <span className="gso">{outils}</span> : plie ? <small className="gso">{plie}</small> : null}
      </div>
      {ouverte && children}
    </section>
  );
}
