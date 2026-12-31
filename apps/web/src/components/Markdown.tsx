import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { cn } from './ui';

/**
 * Safe Markdown + LaTeX renderer (PRD §32/§33). Raw HTML is never rendered
 * (react-markdown escapes it by default), so question content cannot inject scripts.
 */
export function Markdown({ children, className, inline }: { children?: string | null; className?: string; inline?: boolean }) {
  if (!children) return null;
  return (
    <div className={cn('prose prose-slate max-w-none prose-p:my-1.5 prose-img:rounded-lg', inline && 'prose-p:my-0 [&>p]:inline', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {c}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
