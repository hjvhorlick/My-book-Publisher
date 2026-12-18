const express = require('express');
const crypto = require('node:crypto');
const multer = require('multer');
const { db } = require('../db');
const { requireAuth, verifyProjectOwnership } = require('../auth');
const { loadAssetUsage, formatAssetRow, getAssetUsageSignature, createAssetBackup } = require('../assetUsage');
const {
  IMAGE_PROVIDERS,
  getImageProviderKeys,
  searchStockImages,
  validateProviderImageUrl,
  fetchStockImage
} = require('../imageProviders');

const router = express.Router({ mergeParams: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 } // 8 MB max per image
});

const STOCK_SOURCE_HOSTS = {
  pexels: new Set(['pexels.com', 'www.pexels.com']),
  pixabay: new Set(['pixabay.com', 'www.pixabay.com'])
};

function validateStockSourceUrl(providerId, value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    throw new Error('The provider returned an invalid source link.');
  }
  const hostname = url.hostname.toLowerCase();
  const hosts = STOCK_SOURCE_HOSTS[providerId];
  if (!hosts || url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !hosts.has(hostname)) {
    throw new Error('The source link does not belong to the selected stock-image provider.');
  }
  return url.toString();
}

// Search configured stock-image providers for a specific owned project.
router.get('/search', requireAuth, async (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  try {
    const result = await searchStockImages({
      query: req.query.q,
      provider: req.query.provider || 'all',
      keys: getImageProviderKeys(req.user.id),
      count: 12,
      orientation: req.query.orientation
    });
    return res.json(result);
  } catch (error) {
    const status = /at least two characters|choose pexels/i.test(error.message || '') ? 400 : 500;
    return res.status(status).json({ error: error.message || 'Could not search stock images.' });
  }
});

// Import a search result as a normal book asset, preserving provider and creator details.
router.post('/import-stock', requireAuth, async (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const providerId = String(req.body?.provider || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(IMAGE_PROVIDERS, providerId)) {
    return res.status(400).json({ error: 'Choose a valid Pexels or Pixabay search result.' });
  }

  let imageUrl;
  let fallbackImageUrl = '';
  let sourceUrl;
  try {
    imageUrl = validateProviderImageUrl(providerId, req.body?.imageUrl).toString();
    fallbackImageUrl = req.body?.fallbackImageUrl
      ? validateProviderImageUrl(providerId, req.body.fallbackImageUrl).toString()
      : '';
    sourceUrl = validateStockSourceUrl(providerId, req.body?.sourceUrl);
  } catch (error) {
    return res.status(400).json({ error: error.message || 'The stock-image details are invalid.' });
  }

  try {
    let downloadedImage;
    try {
      downloadedImage = await fetchStockImage(providerId, imageUrl);
    } catch (primaryError) {
      const canUseSmallerVersion = fallbackImageUrl && /8 MB book-asset limit|could not be downloaded \(HTTP (?:400|403|404|410)/i.test(primaryError.message || '');
      if (!canUseSmallerVersion) throw primaryError;
      downloadedImage = await fetchStockImage(providerId, fallbackImageUrl);
    }
    const { buffer, mimeType } = downloadedImage;
    const id = `asset-${crypto.randomUUID()}`;
    const receivedPhotoId = String(req.body?.id || 'stock-image').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'stock-image';
    const photoId = receivedPhotoId.startsWith(`${providerId}-`) ? receivedPhotoId.slice(providerId.length + 1) : receivedPhotoId;
    const extension = mimeType === 'image/jpeg' ? 'jpg' : (mimeType.split('/')[1] || 'img').replace(/[^a-z0-9]/gi, '');
    const originalName = `${providerId}-${photoId || 'stock-image'}.${extension}`;
    const filename = `${id}.${extension}`;
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    const now = new Date().toISOString();
    const altText = String(req.body?.altText || '').trim().slice(0, 500);
    const creatorAttribution = String(req.body?.creatorAttribution || `${IMAGE_PROVIDERS[providerId].name} contributor`).trim().slice(0, 200);
    const licenseUrl = IMAGE_PROVIDERS[providerId].licenseUrl;
    const caption = String(req.body?.caption || '').trim().slice(0, 500);
    const placementNotes = `Stock image imported from ${IMAGE_PROVIDERS[providerId].name}. Review the provider’s current license terms before publication.`;

    db.prepare(`
      INSERT INTO assets (id, project_id, user_id, filename, original_name, mime_type, size_bytes, data_url, caption, alt_text, source_url, creator_attribution, license_url, license_type, placement_notes, alignment, width_percent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.params.projectId,
      req.user.id,
      filename,
      originalName,
      mimeType,
      buffer.length,
      dataUrl,
      caption,
      altText,
      sourceUrl,
      creatorAttribution,
      licenseUrl,
      'stock_provider_license',
      placementNotes,
      'center',
      80,
      now
    );

    const { usage } = loadAssetUsage(req.params.projectId);
    const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
    return res.status(201).json({ asset: formatAssetRow(row, usage.assets[id]) });
  } catch (error) {
    const message = error.message || 'Could not import this stock image.';
    const status = /8 MB book-asset limit/i.test(message) ? 413 : 502;
    return res.status(status).json({ error: message });
  }
});

// List project assets
router.get('/', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }
  const { assets: rows, usage } = loadAssetUsage(req.params.projectId);
  return res.json({ assets: rows.map((row) => formatAssetRow(row, usage.assets[row.id])) });
});

// Upload image asset (supports multipart file OR JSON base64 dataUrl)
router.post('/', requireAuth, upload.single('file'), (req, res) => {
  try {
    const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
    if (ownership.error) {
      return res.status(ownership.status).json({ error: ownership.error });
    }

    let originalName = '';
    let mimeType = '';
    let sizeBytes = 0;
    let dataUrl = '';

    if (req.file) {
      originalName = req.file.originalname || 'uploaded-image.png';
      mimeType = req.file.mimetype || 'image/png';
      if (!mimeType.startsWith('image/')) {
        return res.status(400).json({ error: 'Only image files (PNG, JPEG, WEBP, GIF, SVG) are allowed as book assets.' });
      }
      sizeBytes = req.file.size;
      dataUrl = `data:${mimeType};base64,${req.file.buffer.toString('base64')}`;
    } else if (req.body?.dataUrl) {
      dataUrl = String(req.body.dataUrl);
      if (!dataUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Invalid image data URL.' });
      }
      originalName = String(req.body.originalName || 'illustration.png');
      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
      mimeType = match ? match[1] : 'image/png';
      sizeBytes = Math.round((dataUrl.length * 3) / 4);
    } else {
      return res.status(400).json({ error: 'Please provide an image file to upload.' });
    }

    const id = `asset-${crypto.randomUUID()}`;
    const ext = originalName.includes('.') ? originalName.split('.').pop() : 'png';
    const filename = `${id}.${ext}`;
    const now = new Date().toISOString();

    const {
      caption = '',
      altText = '',
      sourceUrl = '',
      creatorAttribution = '',
      licenseUrl = '',
      licenseType = 'own_work',
      placementNotes = '',
      alignment = 'center',
      widthPercent = 80
    } = req.body || {};

    db.prepare(`
      INSERT INTO assets (id, project_id, user_id, filename, original_name, mime_type, size_bytes, data_url, caption, alt_text, source_url, creator_attribution, license_url, license_type, placement_notes, alignment, width_percent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.params.projectId,
      req.user.id,
      filename,
      originalName,
      mimeType,
      sizeBytes,
      dataUrl,
      String(caption).trim(),
      String(altText).trim(),
      String(sourceUrl).trim(),
      String(creatorAttribution).trim(),
      String(licenseUrl).trim(),
      String(licenseType),
      String(placementNotes).trim(),
      String(alignment),
      Number(widthPercent) || 80,
      now
    );

    const { usage } = loadAssetUsage(req.params.projectId);
    const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
    return res.status(201).json({ asset: formatAssetRow(row, usage.assets[id]) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to upload asset.', details: err.message });
  }
});

// Update asset metadata / replace image file while preserving manuscript placement
router.put('/:assetId', requireAuth, upload.single('file'), (req, res) => {
  try {
    const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
    if (ownership.error) {
      return res.status(ownership.status).json({ error: ownership.error });
    }

    const cur = db.prepare('SELECT * FROM assets WHERE id = ? AND project_id = ?').get(req.params.assetId, req.params.projectId);
    if (!cur) {
      return res.status(404).json({ error: 'Asset not found.' });
    }

    let nextDataUrl = cur.data_url;
    let nextMime = cur.mime_type;
    let nextSize = cur.size_bytes;
    let nextOrigName = cur.original_name;

    if (req.file) {
      nextOrigName = req.file.originalname || cur.original_name;
      nextMime = req.file.mimetype || cur.mime_type;
      nextSize = req.file.size;
      nextDataUrl = `data:${nextMime};base64,${req.file.buffer.toString('base64')}`;
    } else if (req.body?.dataUrl && String(req.body.dataUrl).startsWith('data:image/')) {
      nextDataUrl = String(req.body.dataUrl);
      nextSize = Math.round((nextDataUrl.length * 3) / 4);
    }

    const b = req.body || {};
    const nextCaption = b.caption !== undefined ? String(b.caption).trim() : cur.caption;
    const nextAlt = b.altText !== undefined ? String(b.altText).trim() : cur.alt_text;
    const nextLicenseUrl = b.licenseUrl !== undefined ? String(b.licenseUrl).trim() : (cur.license_url || '');
    const nextAlign = b.alignment !== undefined ? String(b.alignment) : cur.alignment;
    const nextWidth = b.widthPercent !== undefined ? (Number(b.widthPercent) || 80) : cur.width_percent;

    db.prepare(`
      UPDATE assets
      SET original_name = ?,
          mime_type = ?,
          size_bytes = ?,
          data_url = ?,
          caption = ?,
          alt_text = ?,
          source_url = ?,
          creator_attribution = ?,
          license_url = ?,
          license_type = ?,
          placement_notes = ?,
          alignment = ?,
          width_percent = ?
      WHERE id = ? AND project_id = ?
    `).run(
      nextOrigName,
      nextMime,
      nextSize,
      nextDataUrl,
      nextCaption,
      nextAlt,
      b.sourceUrl !== undefined ? String(b.sourceUrl).trim() : cur.source_url,
      b.creatorAttribution !== undefined ? String(b.creatorAttribution).trim() : cur.creator_attribution,
      nextLicenseUrl,
      b.licenseType !== undefined ? String(b.licenseType) : cur.license_type,
      b.placementNotes !== undefined ? String(b.placementNotes).trim() : cur.placement_notes,
      nextAlign,
      nextWidth,
      cur.id,
      req.params.projectId
    );

    const { usage } = loadAssetUsage(req.params.projectId);
    const updated = db.prepare('SELECT * FROM assets WHERE id = ?').get(cur.id);
    return res.json({ asset: formatAssetRow(updated, usage.assets[cur.id]) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update asset.', details: err.message });
  }
});

// Report first, then delete only if the exact reviewed usage is still current.
router.delete('/:assetId', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const { assets, usage } = loadAssetUsage(req.params.projectId);
  const current = assets.find((asset) => asset.id === req.params.assetId);
  if (!current) {
    return res.status(404).json({ error: 'Asset not found.' });
  }
  const usageEntry = usage.assets[current.id];
  const confirmed = req.body?.confirmDelete === true || req.query.confirm === 'true';
  const formattedAsset = formatAssetRow(current, usageEntry);
  if (!confirmed) {
    if (!usageEntry.isUnused) {
      return res.status(409).json({
        error: 'This asset is still referenced by the book. Review every location and confirm deletion explicitly.',
        code: 'ASSET_IN_USE',
        confirmationRequired: true,
        removedCount: 0,
        asset: formattedAsset
      });
    }
    return res.json({
      confirmationRequired: true,
      removedCount: 0,
      asset: formattedAsset,
      message: 'Review this unused asset, then confirm deletion explicitly. No asset was deleted and no backup was needed yet.'
    });
  }

  const latest = loadAssetUsage(req.params.projectId);
  const latestCurrent = latest.assets.find((asset) => asset.id === current.id);
  const latestEntry = latestCurrent ? latest.usage.assets[latestCurrent.id] : null;
  const submittedSignature = req.body?.usageSignature || req.query.usageSignature || '';
  if (!latestCurrent || !latestEntry || submittedSignature !== getAssetUsageSignature(latestEntry)) {
    return res.status(409).json({
      error: 'The asset or its references changed after the report. Review the new report before deleting it.',
      code: 'ASSET_USAGE_CHANGED',
      confirmationRequired: true,
      removedCount: 0,
      asset: latestCurrent ? formatAssetRow(latestCurrent, latestEntry) : null
    });
  }

  const backup = createAssetBackup(req.params.projectId, [latestCurrent], latest.usage.assets, 'single-asset-delete');
  db.prepare('DELETE FROM assets WHERE id = ? AND project_id = ?').run(latestCurrent.id, req.params.projectId);
  return res.json({
    success: true,
    backup,
    removedAsset: { id: latestCurrent.id, wasInUse: !latestEntry.isUnused },
    warning: latestEntry.isUnused ? null : 'The asset was deleted after confirmation. Review any remaining references in the book.'
  });
});

// Report unused assets first; confirmed cleanup revalidates every requested ID.
router.post('/cleanup-unused', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const { assets, usage } = loadAssetUsage(req.params.projectId);
  const candidates = assets
    .filter((asset) => usage.assets[asset.id]?.isUnused)
    .map((asset) => formatAssetRow(asset, usage.assets[asset.id]));
  if (req.body?.confirmCleanup !== true) {
    return res.json({
      confirmationRequired: true,
      removedCount: 0,
      candidates,
      message: 'Review the candidate list, then submit its asset IDs with confirmCleanup=true. No assets were deleted.'
    });
  }

  if (!Array.isArray(req.body.assetIds) || req.body.assetIds.length === 0) {
    return res.status(400).json({ error: 'Choose the reviewed asset IDs to remove before confirming cleanup.' });
  }
  const requestedIds = new Set(req.body.assetIds.map(String));
  const selected = assets.filter((asset) => requestedIds.has(asset.id));
  const skippedInUse = selected
    .filter((asset) => !usage.assets[asset.id]?.isUnused)
    .map((asset) => formatAssetRow(asset, usage.assets[asset.id]));
  const removable = selected.filter((asset) => usage.assets[asset.id]?.isUnused);
  const backup = createAssetBackup(req.params.projectId, removable, usage.assets, 'confirmed-unused-cleanup');

  const deleteStatement = db.prepare('DELETE FROM assets WHERE id = ? AND project_id = ?');
  let removedCount = 0;
  for (const asset of removable) {
    removedCount += Number(deleteStatement.run(asset.id, req.params.projectId).changes || 0);
  }
  return res.json({
    confirmationRequired: false,
    removedCount,
    removedIds: removable.map((asset) => asset.id),
    skippedInUse,
    missingIds: [...requestedIds].filter((id) => !selected.some((asset) => asset.id === id)),
    backup,
    message: 'Cleanup revalidated every reference. Only assets that remained unused were removed.'
  });
});

module.exports = router;
