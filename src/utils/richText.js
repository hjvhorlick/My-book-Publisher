// Browser and server share the same rich-text normalization boundary.
// The implementation is ESM so Vite and Node's CommonJS interop can both load it.
export * from '../../shared/richText.mjs';
