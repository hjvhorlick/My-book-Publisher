const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { collectAssetUsage } = require('./documentTraversal');
const { stableStringify } = require('./documentContract');

function loadAssetUsage(projectId) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const chapters = db.prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY order_index ASC').all(projectId);
  const assets = db.prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC').all(projectId);
  const usage = collectAssetUsage({ project: project || {}, chapters, assets });
  return { project, chapters, assets, usage };
}

function getAssetUsageSignature(usageEntry) {
  const locations = (usageEntry?.usageLocations || []).map((location) => ({
    type: location.type || '',
    chapterId: location.chapterId || '',
    pageId: location.pageId || '',
    path: location.path || '',
    match: location.match || ''
  }));
  return crypto.createHash('sha256').update(stableStringify({
    referenceCount: Number(usageEntry?.referenceCount || 0),
    isUnused: Boolean(usageEntry?.isUnused),
    locations
  })).digest('hex');
}

function formatAssetRow(row, usageEntry = null) {
  const usage = usageEntry || {
    usedInChapters: [],
    usageLocations: [],
    referenceCount: 0,
    isUnused: true
  };
  const requiresAttribution = row.license_type === 'cc_by';
  const hasCommercialWarning = row.license_type === 'editorial_only' || row.license_type === 'unknown' || row.license_type === 'stock_provider_license' || (requiresAttribution && !row.creator_attribution);

  return {
    id: row.id,
    projectId: row.project_id,
    userId: row.user_id,
    filename: row.filename,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    dataUrl: row.data_url,
    caption: row.caption || '',
    altText: row.alt_text || '',
    sourceUrl: row.source_url || '',
    creatorAttribution: row.creator_attribution || '',
    licenseUrl: row.license_url || '',
    licenseType: row.license_type || 'own_work',
    placementNotes: row.placement_notes || '',
    alignment: row.alignment || 'center',
    widthPercent: row.width_percent || 80,
    usedInChapters: usage.usedInChapters || [],
    usageLocations: usage.usageLocations || [],
    referenceCount: Number(usage.referenceCount || 0),
    usageSignature: getAssetUsageSignature(usage),
    isUnused: Boolean(usage.isUnused),
    requiresAttribution,
    hasCommercialWarning,
    createdAt: row.created_at
  };
}

function createAssetBackup(projectId, assets, usageById, reason) {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const backupDir = process.env.ASSET_BACKUP_DIR || path.join(__dirname, '..', 'data', 'backups');
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const createdAt = new Date().toISOString();
  const safeProjectId = String(projectId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
  const filename = `asset-backup-${safeProjectId}-${Date.now()}-${crypto.randomUUID()}.json`;
  const payload = {
    schemaVersion: 1,
    kind: 'folio-quill.asset-backup',
    projectId,
    reason,
    createdAt,
    assets: assets.map((asset) => ({
      ...asset,
      usage: usageById[asset.id] ? {
        usedInChapters: usageById[asset.id].usedInChapters,
        usageLocations: usageById[asset.id].usageLocations,
        referenceCount: usageById[asset.id].referenceCount,
        isUnused: usageById[asset.id].isUnused
      } : null
    }))
  };
  fs.writeFileSync(path.join(backupDir, filename), JSON.stringify(payload, null, 2), { mode: 0o600 });
  return { filename, assetCount: assets.length, createdAt };
}

module.exports = {
  loadAssetUsage,
  formatAssetRow,
  getAssetUsageSignature,
  createAssetBackup
};
