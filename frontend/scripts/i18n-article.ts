// Replace complete editorial strings, never substrings of router keys, URLs,
// code samples or other translations. Flight can split one value across scripts.
const FLIGHT = /<script>self\.__next_f\.push\((\[1,"[\s\S]*?"\])\)<\/script>/g;
const JSON_STRING = /"(?:[^"\\]|\\.)*"/g;

function escapeHtml(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
}

function scriptSafe(s: string): string {
  return s.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
}

export function translateArticle(html: string, pairs: [string, string][], lang: string): string {
  const copy = new Map(pairs);
  const escaped = new Map(pairs.map(([src, tr]) => [escapeHtml(src), escapeHtml(tr)]));
  function translate(value: string, dictionary = copy): string {
    const text = value.trim();
    const base = text.replace(/ \| ManifoldGen$/, '');
    const translated = dictionary.get(text) ?? dictionary.get(base);
    if (!translated) return value;
    return value.replace(dictionary.has(text) ? text : base, () => translated);
  }

  function translateJson(json: string): string {
    return json.replace(JSON_STRING, (token, offset) => {
      if (json[offset + token.length] === ':') return token;
      const value: string = JSON.parse(token);
      // Flight doubles initial dollar signs to distinguish text from references.
      const raw = value.startsWith('$$') ? value.slice(1) : value;
      const tr = translate(raw);
      if (tr === raw) return token;
      return JSON.stringify(tr.startsWith('$') ? '$' + tr : tr);
    });
  }

  const chunks = [...html.matchAll(FLIGHT)].map(m => JSON.parse(m[1])[1] as string);
  // Leave byte-counted CSS rows alone. Ordinary model rows are newline delimited.
  const flight = chunks.join('').replace(/^[\da-f]*:[[{].*$/gm, row =>
    translateJson(row).replace('"lang":"en"', '"lang":"' + lang + '"' + (lang === 'ar' ? ',"dir":"rtl"' : '')));
  let cursor = 0;
  let index = 0;
  html = html.replace(FLIGHT, () => {
    const length = chunks[index++].length;
    const chunk = flight.slice(cursor, index === chunks.length ? undefined : cursor + length);
    cursor += length;
    return '<script>self.__next_f.push(' + scriptSafe(JSON.stringify([1, chunk])) + ')</script>';
  });
  // The shared footer is client-rendered, not part of the article's Flight data.
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<(style|pre|code|footer)\b[^>]*>[\s\S]*?<\/\1>|<[^>]*>|[^<]+/gi, part => {
    if (!part.startsWith('<')) return translate(part, escaped);
    if (part.startsWith('<script')) {
      if (!part.startsWith('<script type="application/ld+json">')) return part;
      return part.replace(/>({[\s\S]*})<\/script>$/, (_, json) => '>' + scriptSafe(translateJson(json)) + '</script>');
    }
    if (/^<(style|pre|code|footer)\b/i.test(part)) return part;
    return part.replace(/( (?:content|aria-label|alt)=")([^"]*)"/g,
      (_, prefix, value) => prefix + translate(value, escaped) + '"');
  });
}
