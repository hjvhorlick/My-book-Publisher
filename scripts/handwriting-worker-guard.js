/* Prepend to the pinned official PaddleOCR worker by prepare-handwriting-assets.mjs. */
{
  const nativeFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || String(input);
    const url = new URL(rawUrl, globalThis.location.href);
    // Inline data URLs are local WASM bytes. Network and blob destinations must
    // remain on this origin; there is no CDN, native API, or cloud fallback.
    if (url.protocol !== 'data:' && url.origin !== globalThis.location.origin) {
      throw new Error(`Blocked external handwriting OCR request: ${url.origin}`);
    }
    return nativeFetch(input, init);
  };
}
