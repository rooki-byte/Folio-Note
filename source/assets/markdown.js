/**
 * Self-contained, 100% offline GFM-style Markdown renderer for FolioNote.
 * Escapes raw HTML to stay safe and supports interactive task checkboxes.
 */
window.FolioMarkdown = (function () {
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderInline(text) {
    const codeSpans = [];
    let out = text.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeSpans.length;
      codeSpans.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    out = escapeHtml(out);

    // Images, Audio & Video ![alt](url)
    out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
      const trimmedUrl = String(url || "").trim();
      if (/^folio-enc:\/\//i.test(trimmedUrl)) {
        const encId = escapeHtml(trimmedUrl.slice("folio-enc://".length));
        const lowerAlt = String(alt || "").toLowerCase();
        if (/\.(mp4|webm|mov|m4v|ogv)$/.test(lowerAlt)) {
          return `<video controls class="md-media md-enc-media" data-enc-file="${encId}" preload="metadata" title="${alt}"></video>`;
        }
        if (/\.(mp3|wav|m4a|aac|flac|ogg|oga)$/.test(lowerAlt)) {
          return `<audio controls class="md-media-audio md-enc-media" data-enc-file="${encId}" preload="metadata" title="${alt}"></audio>`;
        }
        return `<img class="md-media md-enc-media" data-enc-file="${encId}" alt="${alt}" />`;
      }
      const safeUrl = sanitizeUrl(url);
      const cleanPath = trimmedUrl.split(/[?#]/)[0].toLowerCase();
      if (/\.(mp4|webm|mov|m4v|ogv)$/.test(cleanPath) || /^data:video\//i.test(cleanPath)) {
        return `<video controls class="md-media" src="${safeUrl}" preload="metadata" title="${alt}"></video>`;
      }
      if (/\.(mp3|wav|m4a|aac|flac|ogg|oga)$/.test(cleanPath) || /^data:audio\//i.test(cleanPath)) {
        return `<audio controls class="md-media-audio" src="${safeUrl}" preload="metadata" title="${alt}"></audio>`;
      }
      return `<img class="md-media" src="${safeUrl}" alt="${alt}" loading="lazy" />`;
    });

    // Inline <c>...</c> or <center>...</center>
    out = out.replace(/&lt;(?:c|center)&gt;([\s\S]*?)&lt;\/(?:c|center)&gt;/gi, (_, inner) => {
      return `<span class="md-center-inline">${inner}</span>`;
    });

    // File mentions [[file:rel_path]]
    out = out.replace(/\[\[file:([^\]]+)\]\]/gi, (_, rawPath) => {
      const clean = String(rawPath || "").trim();
      const label = clean.split("/").pop() || clean;
      return `<a href="folio-file://${escapeHtml(clean)}" class="md-file-mention" data-folio-file="${escapeHtml(
        clean
      )}">📎 ${label}</a>`;
    });

    // Links [text](url)
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
      const safeUrl = sanitizeUrl(url);
      if (/^folio-file:\/\//i.test(String(url || "").trim())) {
        const target = String(url).trim().slice("folio-file://".length);
        return `<a href="${safeUrl}" class="md-file-mention" data-folio-file="${escapeHtml(target)}">📎 ${label}</a>`;
      }
      return `<a href="${safeUrl}" title="${safeUrl}">${label}</a>`;
    });

    // Bold + Italic
    out = out.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    // Italic
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/(^|\s)_([^_]+)_/g, "$1<em>$2</em>");
    // Strikethrough
    out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    // Highlight ==text==
    out = out.replace(/==([^=]+)==/g, "<mark>$1</mark>");

    out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSpans[Number(i)]);
    return out;
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || "").trim();
    if (/^[a-zA-Z]:[\\/]/.test(trimmed)) {
      return escapeHtml("file:///" + trimmed.replace(/\\/g, "/"));
    }
    if (/^(https?:|mailto:|file:|folio-file:|data:image\/|data:audio\/|data:video\/)/i.test(trimmed)) {
      return escapeHtml(trimmed);
    }
    if (!trimmed.includes(":")) {
      return escapeHtml(trimmed);
    }
    return "#";
  }

  function isTableRow(line) {
    const t = line.trim();
    return t.startsWith("|") && t.endsWith("|") && t.length >= 3;
  }

  function isTableSeparator(line) {
    const t = line.trim();
    if (!t.includes("|")) return false;
    const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|");
    return cells.every((c) => /^:?-+:?$/.test(c.trim()));
  }

  function parseTableAlignments(line) {
    const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
    return cells.map((c) => {
      const s = c.trim();
      if (s.startsWith(":") && s.endsWith(":")) return "center";
      if (s.endsWith(":")) return "right";
      return "left";
    });
  }

  function splitTableCells(line) {
    return line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  }

  function render(markdown) {
    const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let i = 0;
    let taskIndex = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Empty line
      if (!trimmed) {
        i++;
        continue;
      }

      // Centered block <c>...</c> or <center>...</center>
      const singleCenter = trimmed.match(/^<(?:c|center)>([\s\S]*)<\/(?:c|center)>$/i);
      if (singleCenter) {
        html.push(`<div class="md-center">${render(singleCenter[1])}</div>`);
        i++;
        continue;
      }
      if (/^<(?:c|center)>$/i.test(trimmed)) {
        const innerLines = [];
        i++;
        while (i < lines.length && !/^<\/(?:c|center)>$/i.test(lines[i].trim())) {
          innerLines.push(lines[i]);
          i++;
        }
        i++; // skip closing tag
        html.push(`<div class="md-center">${render(innerLines.join("\n"))}</div>`);
        continue;
      }

      // Fenced code block ```
      const fenceMatch = trimmed.match(/^```([\w-]*)/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || "text";
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        html.push(
          `<div class="md-code-wrap"><div class="md-code-header"><span class="md-code-lang">${escapeHtml(
            lang
          )}</span><button type="button" class="md-code-copy">Copy</button></div><pre><code>${escapeHtml(
            codeLines.join("\n")
          )}</code></pre></div>`
        );
        continue;
      }

      // Horizontal rule
      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        html.push("<hr />");
        i++;
        continue;
      }

      // Headings
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        html.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        html.push(`<blockquote>${render(quoteLines.join("\n"))}</blockquote>`);
        continue;
      }

      // Table
      if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableCells(line);
        const aligns = parseTableAlignments(lines[i + 1]);
        i += 2;
        const rows = [];
        while (i < lines.length && isTableRow(lines[i])) {
          rows.push(splitTableCells(lines[i]));
          i++;
        }
        let tbl = "<table><thead><tr>";
        headers.forEach((h, idx) => {
          const align = aligns[idx] || "left";
          tbl += `<th style="text-align:${align}">${renderInline(h)}</th>`;
        });
        tbl += "</tr></thead><tbody>";
        rows.forEach((r) => {
          tbl += "<tr>";
          headers.forEach((_, idx) => {
            const align = aligns[idx] || "left";
            tbl += `<td style="text-align:${align}">${renderInline(r[idx] || "")}</td>`;
          });
          tbl += "</tr>";
        });
        tbl += "</tbody></table>";
        html.push(tbl);
        continue;
      }

      // Unordered / Task List
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const itemRaw = lines[i].replace(/^\s*[-*+]\s+/, "");
          const taskMatch = itemRaw.match(/^\[([ xX])\]\s+(.*)$/);
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === "x";
            const idx = taskIndex++;
            items.push(
              `<li class="md-task-item ${checked ? "is-done" : ""}"><label><input type="checkbox" class="md-task-cb" data-task-index="${idx}" ${
                checked ? "checked" : ""
              } /><span>${renderInline(taskMatch[2])}</span></label></li>`
            );
          } else {
            items.push(`<li>${renderInline(itemRaw)}</li>`);
          }
          i++;
        }
        html.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Ordered List
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const itemRaw = lines[i].replace(/^\s*\d+\.\s+/, "");
          items.push(`<li>${renderInline(itemRaw)}</li>`);
          i++;
        }
        html.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !lines[i].trim().startsWith("```") &&
        !lines[i].match(/^#{1,6}\s+/) &&
        !lines[i].trim().startsWith(">") &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^([-*_])\1{2,}$/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      if (paraLines.length === 0) {
        paraLines.push(lines[i]);
        i++;
      }
      html.push(`<p>${paraLines.map(renderInline).join("<br />")}</p>`);
    }

    return html.join("\n");
  }

  function exportAsHtml(title, markdown) {
    const body = render(markdown);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: 'Segoe UI', system-ui, sans-serif; max-width: 820px; margin: 48px auto; padding: 0 24px; line-height: 1.7; color: #1e293b; background: #ffffff; }
  h1, h2, h3 { color: #0f172a; margin-top: 1.6em; }
  code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: Consolas, monospace; font-size: 0.9em; }
  pre { background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; }
  pre code { background: none; color: inherit; padding: 0; }
  blockquote { border-left: 3px solid #6366f1; margin: 16px 0; padding: 4px 16px; color: #475569; background: #f8fafc; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 12px; }
  th { background: #f1f5f9; }
  .md-task-item { list-style: none; margin-left: -20px; }
  .md-task-item.is-done span { text-decoration: line-through; color: #94a3b8; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>`;
  }

  return { render, exportAsHtml };
})();
