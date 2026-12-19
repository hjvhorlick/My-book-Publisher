import { normalizeFigure, normalizeRights } from '../../shared/semanticSchema.mjs';

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

/** Map the existing template caption-slot shape to the canonical figure vocabulary. */
export function captionSlotToFigure(slot = {}) {
  const source = slot && typeof slot === 'object' ? slot : { imageUrl: String(slot || '') };
  const canonicalShaped = hasOwn(source, 'sourceAssetId') && hasOwn(source, 'src') && hasOwn(source, 'rights');
  return normalizeFigure({
    ...source,
    src: canonicalShaped ? (source.src ?? source.imageUrl ?? '') : (source.imageUrl ?? source.src ?? ''),
    caption: canonicalShaped ? (source.caption ?? source.title ?? '') : (source.title ?? source.caption ?? ''),
    alt: canonicalShaped
      ? (source.alt ?? source.altText ?? source.description ?? '')
      : (source.altText ?? source.alt ?? source.description ?? ''),
    rights: source.rights || null
  });
}

/** Write a canonical figure back without discarding unknown legacy slot fields. */
export function figureToCaptionSlot(value, current = {}) {
  const figure = normalizeFigure(value);
  return {
    ...(current && typeof current === 'object' ? current : {}),
    assetId: figure.assetId,
    sourceAssetId: figure.sourceAssetId,
    sourceSrc: figure.sourceSrc,
    imageUrl: figure.src,
    src: figure.src,
    title: figure.caption,
    caption: figure.caption,
    alt: figure.alt,
    altText: figure.alt,
    location: figure.location,
    crop: figure.crop,
    rights: figure.rights
  };
}

export function rightsFromAsset(asset = {}) {
  return normalizeRights({
    creator: asset.creatorAttribution || '',
    license: asset.licenseType || '',
    licenseUrl: asset.licenseUrl || '',
    sourceUrl: asset.sourceUrl || '',
    note: asset.placementNotes || ''
  });
}

/**
 * Select a different library asset without carrying its predecessor's crop or
 * rights to the new image. Page caption/location context is retained by default.
 */
export function figureFromAsset(asset, current = {}, {
  preserveAlt = false,
  preserveCaption = true,
  preserveCrop = false,
  preserveRights = false
} = {}) {
  if (!asset?.id) return captionSlotToFigure(current);
  const previous = normalizeFigure(current);
  const src = asset.dataUrl || asset.data_url || asset.fileUrl || asset.file_url || '';
  const sameAsset = String(previous.assetId || '') === String(asset.id)
    || String(previous.sourceAssetId || '') === String(asset.id);
  return normalizeFigure({
    ...previous,
    assetId: String(asset.id),
    sourceAssetId: String(asset.id),
    sourceSrc: '',
    src,
    alt: preserveAlt && sameAsset ? previous.alt : String(asset.altText || asset.alt_text || ''),
    caption: preserveCaption ? (previous.caption || String(asset.caption || '')) : String(asset.caption || ''),
    crop: preserveCrop && sameAsset ? previous.crop : null,
    rights: preserveRights && sameAsset ? previous.rights : rightsFromAsset(asset)
  });
}

/** Metadata sent with an uploaded original or cropped derivative asset. */
export function assetUploadMetadata(figureValue = {}) {
  const figure = normalizeFigure(figureValue);
  return {
    caption: figure.caption,
    altText: figure.alt,
    sourceUrl: figure.rights.sourceUrl,
    creatorAttribution: figure.rights.creator,
    licenseUrl: figure.rights.licenseUrl,
    licenseType: figure.rights.license || 'own_work',
    placementNotes: figure.rights.note
  };
}

export function mergeFigurePatch(current, patch = {}) {
  const previous = normalizeFigure(current);
  const next = patch && typeof patch === 'object' ? patch : {};
  return normalizeFigure({
    ...previous,
    ...next,
    rights: hasOwn(next, 'rights')
      ? (next.rights === null
        ? normalizeRights(null)
        : normalizeRights({ ...previous.rights, ...(next.rights || {}) }))
      : previous.rights,
    crop: hasOwn(next, 'crop') ? next.crop : previous.crop
  });
}
