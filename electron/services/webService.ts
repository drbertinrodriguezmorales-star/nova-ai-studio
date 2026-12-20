import type { WebPageDigest, WebSearchResult } from '../../shared/types';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripHtmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(header|footer|nav|aside)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|br|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeHtmlEntities(cleaned)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();

  return { title, text };
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>()]+/gi) ?? [];
  const unique = Array.from(
    new Set(matches.map((u) => u.replace(/[.,;:!?]+$/, '')))
  );
  return unique.slice(0, 3);
}

/**
 * Fetches and extracts readable text from a public HTTP/HTTPS webpage.
 * Only called when the user explicitly turns ON the optional Web Mode.
 */
export async function fetchWebPageDigest(url: string, maxChars = 6500): Promise<WebPageDigest | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const raw = await res.text();
    const { title, text } = stripHtmlToText(raw);
    if (!text) return null;

    return {
      url,
      title: title || parsed.hostname,
      text: text.slice(0, maxChars),
    };
  } catch {
    return null;
  }
}

function unwrapDuckDuckGoUrl(rawHref: string): string {
  try {
    const decoded = decodeHtmlEntities(rawHref);
    if (decoded.includes('uddg=')) {
      const full = decoded.startsWith('//') ? `https:${decoded}` : decoded.startsWith('/') ? `https://duckduckgo.com${decoded}` : decoded;
      const u = new URL(full);
      const target = u.searchParams.get('uddg');
      if (target) return decodeURIComponent(target);
    }
    if (/^https?:\/\//i.test(decoded)) return decoded;
  } catch {
    // Ignore invalid href
  }
  return '';
}

/**
 * Free, zero-API-key web search using DuckDuckGo HTML endpoint + Wikipedia Spanish fallback.
 * Only runs when the user explicitly turns ON Web Mode.
 */
export async function searchWeb(query: string, maxResults = 5): Promise<WebSearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const results: WebSearchResult[] = [];

  // 1. DuckDuckGo HTML search
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}&kl=mx-es`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const html = await res.text();
      const blocks = html.split(/class="result__body"/g).slice(1);
      for (const block of blocks) {
        if (results.length >= maxResults) break;
        const linkMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
        if (!linkMatch) continue;
        const resolvedUrl = unwrapDuckDuckGoUrl(linkMatch[1]);
        const title = decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        const snippet = snippetMatch
          ? decodeHtmlEntities(snippetMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
          : '';
        if (resolvedUrl && title) {
          results.push({ title, url: resolvedUrl, snippet });
        }
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Fallback: Wikipedia OpenSearch / Search API (reliable, zero-key)
  if (results.length === 0) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const wikiUrl = `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&utf8=&format=json&srlimit=${maxResults}`;
      const res = await fetch(wikiUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
        };
        for (const item of data.query?.search ?? []) {
          results.push({
            title: item.title,
            url: `https://es.wikipedia.org/?curid=${item.pageid}`,
            snippet: decodeHtmlEntities(item.snippet.replace(/<[^>]+>/g, '')).trim(),
          });
        }
      }
    } catch {
      // Offline / no network available
    }
  }

  return results.slice(0, maxResults);
}

/**
 * Builds an enriched web context block: reads any URLs pasted by the user AND runs a web search.
 */
export async function gatherWebContextForPrompt(promptText: string): Promise<{
  sources: WebSearchResult[];
  contextBlock: string;
}> {
  const pastedUrls = extractUrlsFromText(promptText);
  const sources: WebSearchResult[] = [];
  const sections: string[] = [];

  // Read any explicitly pasted URLs first
  for (const url of pastedUrls) {
    const digest = await fetchWebPageDigest(url, 4500);
    if (digest) {
      sources.push({
        title: digest.title,
        url: digest.url,
        snippet: digest.text.slice(0, 260),
      });
      sections.push(`[PÁGINA WEB LEÍDA: ${digest.title} (${digest.url})]\n${digest.text}`);
    }
  }

  // Run web search if no URLs were pasted or there's also a question
  const queryWithoutUrls = promptText.replace(/https?:\/\/\S+/g, '').trim();
  if (queryWithoutUrls.length >= 4 && sections.length < 2) {
    const hits = await searchWeb(queryWithoutUrls, 5);
    for (const hit of hits) {
      if (!sources.some((s) => s.url === hit.url)) {
        sources.push(hit);
      }
    }
    if (hits.length > 0) {
      const hitLines = hits
        .map((h, i) => `[Web ${i + 1}] ${h.title}\nURL: ${h.url}\nResumen: ${h.snippet}`)
        .join('\n\n');
      sections.push(`RESULTADOS DE BÚSQUEDA WEB EN TIEMPO REAL:\n\n${hitLines}`);
    }
  }

  if (sections.length === 0) {
    return { sources: [], contextBlock: '' };
  }

  const today = new Date().toISOString().slice(0, 10);
  return {
    sources,
    contextBlock: `INFORMACIÓN ACTUALIZADA DE INTERNET (Fecha: ${today} — cita las fuentes cuando sea útil):\n\n${sections.join('\n\n---\n\n')}`,
  };
}
