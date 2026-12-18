function isDemoModeEnabled(env = process.env) {
  return String(env.FOLIO_QUILL_DEMO_MODE || '').trim().toLowerCase() === 'true';
}

module.exports = { isDemoModeEnabled };
