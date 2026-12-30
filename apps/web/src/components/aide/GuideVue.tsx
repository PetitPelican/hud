// Le guide à l'écran : son sommaire et une page.
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { PAGES } from "./guide.ts";
import { D, Trait } from "./icones.tsx";

export function Sommaire({ voir }: { voir: (id: string) => void }) {
  return (
    <div className="ad-li">
      {PAGES.map((p) => (
        <button type="button" key={p.id} data-guide={p.id} onClick={() => voir(p.id)}>
          <span>{p.titre}</span>
          <Trait d={D.droite} size={14} />
        </button>
      ))}
    </div>
  );
}

export function PageDuGuide({ id, voir }: { id: string; voir: (id: string) => void }) {
  const i = PAGES.findIndex((p) => p.id === id);
  const page = PAGES[i];
  const suivante = PAGES[i + 1];
  if (!page) return null;
  const rendu: Components = {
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
  return (
    <>
      <div className="ad-md" data-page={page.id}>
        <Markdown remarkPlugins={[remarkGfm]} components={rendu}>
          {page.texte}
        </Markdown>
      </div>
      {suivante && (
        <div className="ad-li">
          <button type="button" data-guide={suivante.id} onClick={() => voir(suivante.id)}>
            <span>
              <small>Page suivante</small>
              {suivante.titre}
            </span>
            <Trait d={D.droite} size={14} />
          </button>
        </div>
      )}
    </>
  );
}
