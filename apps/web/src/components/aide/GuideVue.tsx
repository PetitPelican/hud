// Le guide à l'écran : des pages à ouvrir, le sommaire en groupes et une page.
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { GROUPES } from "../../lib/aide-sommaire.ts";
import { PAGES, titrePage } from "./guide.ts";
import { D, Trait } from "./icones.tsx";

/** `livre` : faux au sommaire, où les noms de groupe disent déjà qu'on est dans le guide. */
export function Pages({ ids, voir, livre = true }: { ids: readonly string[]; voir: (id: string) => void; livre?: boolean }) {
  return (
    <div className="ad-li">
      {ids.map((id) => (
        <button type="button" key={id} data-guide={id} onClick={() => voir(id)}>
          {livre && <Trait d={D.livre} />}
          <span className="ad-mu">{titrePage(id)}</span>
          <Trait d={D.droite} size={14} />
        </button>
      ))}
    </div>
  );
}

/** `colonnes` : en grand, les groupes se rangent sur deux colonnes. */
export function Sommaire({ voir, colonnes = false }: { voir: (id: string) => void; colonnes?: boolean }) {
  const groupes = GROUPES.map((g) => (
    <section key={g.nom}>
      <h3 className="ad-lib">{g.nom}</h3>
      <Pages ids={g.pages} voir={voir} livre={false} />
    </section>
  ));
  return <div className={colonnes ? "ad-col" : "ad-groupes"}>{groupes}</div>;
}

/** Le titre de la page est dit par la tête ; précédente et suivante, dans l'ordre du guide, sont au pied. */
export function PageDuGuide({ id, voir }: { id: string; voir: (id: string) => void }) {
  const i = PAGES.findIndex((p) => p.id === id);
  const page = PAGES[i];
  if (!page) return null;
  const rendu: Components = {
    h1: () => null,
    a: ({ href, children }) => {
      const vers = /^(\d\d)-[\w-]+\.md/.exec(href ?? "")?.[1];
      return vers ? (
        <button type="button" data-guide={vers} onClick={() => voir(vers)}>
          {children}
        </button>
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    },
  };
  const voisine = (k: number, mot: string, cote: string) =>
    PAGES[k] && (
      <button type="button" className={cote} data-guide={PAGES[k].id} onClick={() => voir(PAGES[k]!.id)}>
        <small>{mot}</small>
        <span className="ad-mu">{titrePage(PAGES[k].id)}</span>
      </button>
    );
  return (
    <>
      <div className="ad-md" data-page={page.id}>
        <Markdown remarkPlugins={[remarkGfm]} components={rendu}>
          {page.texte}
        </Markdown>
      </div>
      <nav className="ad-pp" aria-label="Pages voisines">
        {voisine(i - 1, "Précédente", "avant")}
        {voisine(i + 1, "Suivante", "apres")}
      </nav>
    </>
  );
}
