import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "../lib/api";
import { safeMarkdownUrl } from "../lib/markdownPolicy";

// Links render as buttons that open the validated URL in the OS browser
// through a Rust command. They never navigate the main WebView.
const components: Components = {
  a({ href, children }) {
    const safe = safeMarkdownUrl(href);
    if (!safe) {
      return (
        <span className="md-blocked-link" title="Blocked link">
          {children}
        </span>
      );
    }
    return (
      <button
        type="button"
        className="md-link cursor-pointer underline decoration-cyan-400/60 underline-offset-2"
        title={`Open in browser: ${safe}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void api.openExternalUrl(safe).catch(() => {});
        }}
      >
        {children}
      </button>
    );
  },
  img({ src, alt }) {
    const safe = safeMarkdownUrl(src);
    if (!safe) return <span className="md-blocked-link">{alt ?? ""}</span>;
    return <img src={safe} alt={alt ?? ""} className="max-w-full" loading="lazy" />;
  },
};

export default function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
