import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Gli elementi dell'anteprima Markdown con le classi dell'app: non c'è il plugin "typography" di
 * Tailwind, e per una nota bastano titoli, elenchi, tabelle e codice. `react-markdown` non esegue
 * l'HTML scritto nel testo e toglie i link `javascript:`: l'anteprima resta solo testo formattato.
 */
const markdownComponents: Components = {
    h1: (props) => <h1 className="mt-4 mb-2 text-2xl font-semibold first:mt-0" {...props} />,
    h2: (props) => <h2 className="mt-4 mb-2 text-xl font-semibold first:mt-0" {...props} />,
    h3: (props) => <h3 className="mt-3 mb-1 text-lg font-semibold first:mt-0" {...props} />,
    p: (props) => <p className="my-2" {...props} />,
    ul: (props) => <ul className="my-2 list-disc pl-6" {...props} />,
    ol: (props) => <ol className="my-2 list-decimal pl-6" {...props} />,
    a: (props) => (
        <a className="text-primary underline underline-offset-4" target="_blank" rel="noreferrer" {...props} />
    ),
    blockquote: (props) => <blockquote className="my-2 border-l-4 pl-3 text-muted-foreground" {...props} />,
    code: (props) => <code className="rounded-sm bg-muted px-1 font-mono text-sm" {...props} />,
    pre: (props) => <pre className="my-2 overflow-x-auto rounded-sm bg-muted p-3 text-sm" {...props} />,
    table: (props) => (
        <div className="my-2 overflow-x-auto">
            <table className="border-collapse text-sm" {...props} />
        </div>
    ),
    th: (props) => <th className="border px-2 py-1 text-left font-semibold" {...props} />,
    td: (props) => <td className="border px-2 py-1" {...props} />,
    hr: () => <hr className="my-4" />,
};

/**
 * Testo Markdown con lo stile dell'app: l'anteprima dei file `.md` dei clienti e le note di rilascio
 * in Impostazioni → Aggiornamenti. Da caricare con un import dinamico, come fanno i due che lo usano:
 * la libreria Markdown non pesa sul resto dell'app.
 */
const MarkdownText = ({ children }: { children: string }) => (
    <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {children}
    </Markdown>
);

export default MarkdownText;
