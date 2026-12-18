import React from 'react';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, *italic*, or `code` safely without dangerouslySetInnerHTML
  const regex = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIdx++}`} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${partIdx++}`} className="italic text-sky-100/95">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${partIdx++}`}
          className="px-1.5 py-0.5 rounded bg-sky-300/12 font-mono text-[12px] text-sky-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }

  return nodes;
}

export function MarkdownMessage({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let keyCounter = 0;

  const flushList = () => {
    if (!listItems.length || !listType) return;
    if (listType === 'ul') {
      blocks.push(
        <ul key={`list-${keyCounter++}`} className="space-y-1.5 pl-4 list-disc marker:text-sky-300/80">
          {listItems}
        </ul>
      );
    } else {
      blocks.push(
        <ol
          key={`list-${keyCounter++}`}
          className="space-y-1.5 pl-4 list-decimal marker:text-sky-300/80"
        >
          {listItems}
        </ol>
      );
    }
    listItems = [];
    listType = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);

    if (bulletMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(
        <li key={`li-${keyCounter++}`} className="leading-relaxed">
          {renderInline(bulletMatch[1], `li-${keyCounter}`)}
        </li>
      );
    } else if (orderedMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(
        <li key={`oli-${keyCounter++}`} className="leading-relaxed">
          {renderInline(orderedMatch[1], `oli-${keyCounter}`)}
        </li>
      );
    } else if (headingMatch) {
      flushList();
      blocks.push(
        <p key={`h-${keyCounter++}`} className="font-semibold text-white pt-1">
          {renderInline(headingMatch[1], `h-${keyCounter}`)}
        </p>
      );
    } else {
      flushList();
      blocks.push(
        <p key={`p-${keyCounter++}`} className="leading-relaxed">
          {renderInline(trimmed, `p-${keyCounter}`)}
        </p>
      );
    }
  }

  flushList();

  return <div className="space-y-2">{blocks}</div>;
}
