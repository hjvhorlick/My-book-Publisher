import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crop, FlipHorizontal, LoaderCircle, Search, Settings2, Upload } from 'lucide-react';
import { getVisualTemplateForProject } from '../data/visualTemplatesCatalog';
import { getTemplatePageStructures } from '../data/templatePageStructures';
import { apiRequest } from '../api/client';
import { migrateLegacyPageStructuredData } from '../utils/legacyPageMigration';
import TemplateStructurePageRenderer from './TemplateStructurePageRenderer';
import PageStructureMiniPreview, { SAMPLE_ART_BY_CATEGORY } from './PageStructureMiniPreview';
import BookImage from './BookImage';
import { preloadImages } from '../utils/preloadImages';
import StockImageSearchModal from './StockImageSearchModal';
import ImageCropEditor from './ImageCropEditor';
import FigureInspector from './FigureInspector';
import { getImageSlotRule } from '../data/slotRules';
import { richHtmlToPlainText } from '../utils/richText';
import {
  assetUploadMetadata,
  captionSlotToFigure,
  figureFromAsset,
  figureToCaptionSlot,
  mergeFigurePatch
} from '../utils/figureMetadata';

const DEFAULT_ARTWORK_BY_TEMPLATE = {
  // Photo Books
  'photo-warm-family': ['/sample-artwork/wedding-walk.jpg', '/sample-artwork/nature-ferns.jpg', '/sample-artwork/wedding-dance.jpg', '/sample-artwork/wedding-confetti.jpg'],
  'photo-modern-minimal': ['/sample-artwork/nature-waterfall.jpg', '/sample-artwork/nature-ferns.jpg', '/sample-artwork/wedding-walk.jpg', '/sample-artwork/mag-couture.jpg', '/sample-artwork/nature-mushrooms.jpg'],
  'photo-gallery-frame': ['/sample-artwork/nature-waterfall.jpg', '/sample-artwork/book-harbor.jpg', '/sample-artwork/nature-ferns.jpg', '/sample-artwork/nature-mushrooms.jpg'],
  'photo-vintage-polaroid': ['/sample-artwork/wedding-walk.jpg', '/sample-artwork/wedding-confetti.jpg', '/sample-artwork/nature-waterfall.jpg', '/sample-artwork/wedding-dance.jpg'],
  'photo-botanical-sage': ['/sample-artwork/nature-waterfall.jpg', '/sample-artwork/nature-ferns.jpg', '/sample-artwork/nature-mushrooms.jpg', '/sample-artwork/story-squirrel.jpg'],
  'photo-wedding-ivory': ['/sample-artwork/wedding-walk.jpg', '/sample-artwork/wedding-bride.jpg', '/sample-artwork/wedding-dance.jpg', '/sample-artwork/wedding-confetti.jpg'],
  'photo-monochrome-noir': ['/sample-artwork/mag-sculpture.jpg', '/sample-artwork/book-harbor.jpg', '/sample-artwork/book-homestead.jpg', '/sample-artwork/nature-ferns.jpg'],
  'photo-sunset-terracotta': ['/sample-artwork/mag-runner.jpg', '/sample-artwork/nature-waterfall.jpg', '/sample-artwork/nature-mushrooms.jpg', '/sample-artwork/wedding-confetti.jpg'],
  // Cookbooks
  'cook-warm-border': ['/sample-artwork/dish-bistro.jpg'],
  'cook-modern-spread': ['/sample-artwork/dish-bistro.jpg'],
  'cook-cozy-bakehouse': ['/sample-artwork/dish-bistro.jpg'],
  'cook-mediterranean-sun': ['/sample-artwork/dish-bistro.jpg'],
  'cook-rustic-farmhouse': ['/sample-artwork/dish-bistro.jpg'],
  'cook-plant-botanical': ['/sample-artwork/nature-ferns.jpg'],
  'cook-french-bistro': ['/sample-artwork/dish-bistro.jpg'],
  'cook-fiesta-spice': ['/sample-artwork/dish-bistro.jpg'],
  // Magazines
  'mag-bold-editorial': ['/sample-artwork/mag-sculpture.jpg'],
  'mag-lifestyle-minimal': ['/sample-artwork/nature-ferns.jpg'],
  'mag-indigo-digest': ['/sample-artwork/info-studio.jpg', '/sample-artwork/wedding-confetti.jpg'],
  'mag-art-culture': ['/sample-artwork/mag-sculpture.jpg'],
  'mag-tech-future': ['/sample-artwork/info-studio.jpg'],
  'mag-travel-wanderlust': ['/sample-artwork/nature-waterfall.jpg'],
  'mag-fashion-vogue': ['/sample-artwork/mag-couture.jpg', '/sample-artwork/wedding-bride.jpg'],
  'mag-sports-action': ['/sample-artwork/mag-runner.jpg'],
  // Children's Picture Books
  'story-starlight-frame': ['/sample-artwork/story-lantern.jpg'],
  'story-sunny-adventure': ['/sample-artwork/story-balloon.jpg'],
  'story-ocean-treasure': ['/sample-artwork/story-turtle.jpg'],
  'story-woodland-friends': ['/sample-artwork/story-squirrel.jpg'],
  'story-cosmic-rocket': ['/sample-artwork/story-rocket.jpg'],
  'story-fairy-castle': ['/sample-artwork/story-dragon.jpg'],
  'story-dino-jungle': ['/sample-artwork/story-dragon.jpg'],
  'story-pastel-lullaby': ['/sample-artwork/story-lantern.jpg'],
  // How-To & Guide Books
  'info-blue-guide': ['/sample-artwork/info-studio.jpg'],
  'info-emerald-handbook': ['/sample-artwork/nature-ferns.jpg'],
  'info-amber-workshop': ['/sample-artwork/info-joinery.jpg'],
  'info-purple-masterclass': ['/sample-artwork/info-studio.jpg'],
  'info-teal-wellness': ['/sample-artwork/mag-runner.jpg'],
  'info-slate-business': ['/sample-artwork/info-studio.jpg'],
  'info-coral-parenting': ['/sample-artwork/info-studio.jpg'],
  'info-indigo-tech': ['/sample-artwork/nature-waterfall.jpg'],
  // Story, Memoir & Chapter Books
  'book-modern-clean': ['/sample-artwork/nature-waterfall.jpg'],
  'book-warm-classic': ['/sample-artwork/book-homestead.jpg'],
  'book-vintage-memoir': ['/sample-artwork/book-homestead.jpg'],
  'book-thriller-noir': ['/sample-artwork/book-harbor.jpg'],
  'book-romance-blush': ['/sample-artwork/wedding-bride.jpg'],
  'book-scifi-cosmos': ['/sample-artwork/book-harbor.jpg'],
  'book-poetry-ivory': ['/sample-artwork/nature-ferns.jpg'],
  'book-historical-crest': ['/sample-artwork/book-homestead.jpg']
};

export default function ExactTemplatePageRenderer({
  project,
  chapter,
  chapterIndex = 0,
  totalChapters = 1,
  pageIndex = 0,
  totalPages = 1,
  chapterSummaries = [],
  assets = [],
  editable = true,
  aiConfigured = false,
  onSaveChapter,
  onRegisterSave,
  onRegisterPreview,
  onDraftChange,
  onAssetsChanged,
  onBackToIndex,
  onOpenAiSettings
}) {
  const fileInputRef = useRef(null);
  const activePhotoTargetRef = useRef(null);
  const pageDraftSaveRef = useRef(null);
  const pageDraftPreviewRef = useRef(null);
  const previewContextRef = useRef(null);
  const migrationAttemptsRef = useRef(new Set());
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingPageLayout, setSavingPageLayout] = useState(false);
  const [stockSearchOpen, setStockSearchOpen] = useState(false);
  const [stockSlotRule, setStockSlotRule] = useState(null);
  const [cropSession, setCropSession] = useState(null);
  const [figureSession, setFigureSession] = useState(null);
  const [stockSearchInitialQuery, setStockSearchInitialQuery] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [layoutError, setLayoutError] = useState('');

  const categoryId = project?.publicationType || project?.bookType || 'photobook';
  const visualTemplate = getVisualTemplateForProject(project || {});
  const fontFamily = project?.coverConfig?.fontFamily || visualTemplate.fontFamily || 'Plus Jakarta Sans';
  const pageMigration = migrateLegacyPageStructuredData(chapter, categoryId);
  const pageData = pageMigration.structuredData;
  const rawStructure = pageData.pageStructure;
  const hasValidStructure = rawStructure !== null && rawStructure !== undefined && Number.isInteger(Number(rawStructure)) && Number(rawStructure) >= 0 && Number(rawStructure) < 5;
  const sourcePageStructureIndex = hasValidStructure
    ? Number(rawStructure) % 5
    : ((Number(pageIndex) || 0) % 5 + 5) % 5;
  const [selectedPageStructure, setSelectedPageStructure] = useState(sourcePageStructureIndex);
  const [isFlipped, setIsFlipped] = useState(Boolean(pageData.isFlipped));
  const pageStructures = useMemo(
    () => getTemplatePageStructures(categoryId, visualTemplate),
    [categoryId, visualTemplate]
  );
  const defaultArtList = DEFAULT_ARTWORK_BY_TEMPLATE[visualTemplate.id] || ['/sample-artwork/nature-waterfall.jpg'];
  const pageForEditor = useMemo(
    () => chapter ? { ...chapter, structuredData: pageData } : null,
    [chapter, pageData]
  );

  const registerPageDraftSave = useCallback((savePage) => {
    pageDraftSaveRef.current = savePage;
    onRegisterSave?.(savePage);
  }, [onRegisterSave]);

  const registerPageDraftPreview = useCallback((getPreviewPatch) => {
    pageDraftPreviewRef.current = getPreviewPatch;
  }, []);

  // Keep the latest editor context readable by the Preview button. The
  // getter combines the page renderer's unsaved draft patch with the layout
  // currently chosen here, so the preview is the finished page as it stands.
  previewContextRef.current = { chapter, pageData, pageStructures, selectedPageStructure, isFlipped };

  const getPagePreviewPatch = useCallback(() => {
    const context = previewContextRef.current || {};
    const draftPatch = pageDraftPreviewRef.current?.() || null;
    const structure = context.pageStructures?.[context.selectedPageStructure];
    return {
      ...(draftPatch || {}),
      title: draftPatch?.title ?? context.chapter?.title ?? '',
      subtitle: draftPatch?.subtitle ?? context.chapter?.subtitle ?? '',
      contentHtml: draftPatch?.contentHtml ?? context.chapter?.contentHtml ?? '',
      structuredData: {
        ...(context.pageData || {}),
        ...(draftPatch?.structuredData || {}),
        pageStructure: context.selectedPageStructure ?? 0,
        isFlipped: Boolean(context.isFlipped),
        ...(structure ? {
          structureName: structure.name,
          borderElement: structure.borderName,
          frameElement: structure.frameName,
          cardElement: structure.cardName
        } : {})
      }
    };
  }, []);

  useEffect(() => {
    if (!onRegisterPreview) return undefined;
    onRegisterPreview(getPagePreviewPatch);
    return () => onRegisterPreview(null);
  }, [onRegisterPreview, getPagePreviewPatch]);

  useEffect(() => {
    preloadImages([
      ...defaultArtList,
      ...(SAMPLE_ART_BY_CATEGORY[categoryId] || []),
      ...(Array.isArray(pageData.captions) ? pageData.captions.map((slot) => slot?.imageUrl) : []),
      pageData.heroImageUrl,
      visualTemplate.previewImage
    ]);
  }, [categoryId, chapter?.id, pageIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSelectedPageStructure(sourcePageStructureIndex);
    setIsFlipped(Boolean(pageData.isFlipped));
    setLayoutError('');
  }, [chapter?.id, pageIndex, sourcePageStructureIndex, pageData.isFlipped]);

  // Upgrade saved pages in place the first time they are opened. The migration only
  // adds common editor fields and the default structure; it keeps legacy data intact.
  useEffect(() => {
    if (!editable || !onSaveChapter || !chapter?.id || (hasValidStructure && !pageMigration.changed)) return;
    const attemptKey = `${chapter.id}:${pageIndex}:${chapter.updatedAt || ''}:${sourcePageStructureIndex}`;
    if (migrationAttemptsRef.current.has(attemptKey)) return;
    migrationAttemptsRef.current.add(attemptKey);
    const structure = pageStructures[sourcePageStructureIndex];
    Promise.resolve(onSaveChapter(chapter.id, {
      title: chapter.title,
      subtitle: chapter.subtitle,
      sectionType: chapter.sectionType,
      layoutId: visualTemplate.layoutId,
      contentHtml: chapter.contentHtml || '',
      structuredData: {
        ...pageData,
        pageStructure: sourcePageStructureIndex,
        ...(structure ? {
          structureName: structure.name,
          borderElement: structure.borderName,
          frameElement: structure.frameName,
          cardElement: structure.cardName
        } : {})
      }
    })).catch((error) => {
      console.error('Could not prepare this page for the common editor:', error);
    });
  }, [
    editable,
    onSaveChapter,
    chapter?.id,
    chapter?.updatedAt,
    chapter?.title,
    chapter?.subtitle,
    chapter?.sectionType,
    chapter?.contentHtml,
    pageIndex,
    hasValidStructure,
    pageMigration.changed,
    pageData,
    pageStructures,
    sourcePageStructureIndex,
    visualTemplate.layoutId
  ]);

  const savePageControl = async (field, value) => {
    if (!editable || !onSaveChapter || !chapter?.id) return;
    const structure = field === 'pageStructure' ? pageStructures[value] : null;
    await onSaveChapter(chapter.id, {
      title: chapter.title,
      subtitle: chapter.subtitle,
      sectionType: chapter.sectionType,
      layoutId: visualTemplate.layoutId,
      structuredData: {
        [field]: value,
        ...(structure ? {
          structureName: structure.name,
          borderElement: structure.borderName,
          frameElement: structure.frameName,
          cardElement: structure.cardName
        } : {})
      }
    });
  };

  const handleSelectPageStructure = async (index) => {
    if (savingPageLayout || index === selectedPageStructure) return;
    setSavingPageLayout(true);
    setLayoutError('');
    try {
      await pageDraftSaveRef.current?.();
      await savePageControl('pageStructure', index);
      setSelectedPageStructure(index);
    } catch (error) {
      setLayoutError(error.message || 'Could not save this page layout. Try again.');
    } finally {
      setSavingPageLayout(false);
    }
  };

  // The frame's exact designed shape, refined by measuring the rendered slot.
  const refineSlotRule = (event, target, heightClass) => {
    let measuredAspect;
    try {
      const slotElement = event?.currentTarget?.closest?.('[data-image-slot]');
      if (slotElement?.clientWidth > 0 && slotElement?.clientHeight > 0) {
        measuredAspect = slotElement.clientWidth / slotElement.clientHeight;
      }
    } catch { /* recorded registry values still apply */ }
    return getImageSlotRule({ heightClass: heightClass || 'h-48', shape: target?.shape || 'rect', measuredAspect });
  };

  const closeCropSession = () => {
    setCropSession((session) => {
      if (session?.objectUrl) URL.revokeObjectURL(session.objectUrl);
      return null;
    });
  };

  const createImageAsset = async (fileOrBlob, displayName, target, figure) => {
    const formData = new FormData();
    if (typeof File !== 'undefined' && fileOrBlob instanceof File) {
      formData.append('file', fileOrBlob);
    } else {
      formData.append('file', new File([fileOrBlob], `${(displayName || 'photo').replace(/\.[^.]+$/, '')}-framed.jpg`, { type: 'image/jpeg' }));
    }
    formData.append('title', (displayName || 'photo').replace(/\.[^.]+$/, ''));
    formData.append('assetType', 'illustration');
    formData.append('chapterId', chapter.id);
    const metadata = assetUploadMetadata(figure);
    for (const [key, value] of Object.entries(metadata)) formData.append(key, String(value ?? ''));
    const created = await apiRequest(`/api/projects/${project.id}/assets`, {
      method: 'POST',
      body: formData
    });
    if (!created?.asset?.id) throw new Error('The image was uploaded but its asset record could not be read. Please try again.');
    await onAssetsChanged?.();
    return created.asset;
  };

  const applyPhotoToTarget = (url, target, metadata = {}) => {
    if (!target || !url) return;
    if (target.type === 'captionSlot' && target.onImageChange) {
      target.onImageChange(url, { ...metadata, src: url });
      return;
    }
    const nextCaptions = Array.from({ length: target.totalCount || 1 }, (_, index) => {
      const old = Array.isArray(pageData.captions) ? pageData.captions[index] || {} : {};
      if (index !== target.index) return old;
      const nextFigure = mergeFigurePatch(captionSlotToFigure(old), { ...metadata, src: url });
      return figureToCaptionSlot(nextFigure, old);
    });
    void savePageControl('captions', nextCaptions);
  };

  const applyFigureWithAccessibilityCheck = (target, nextFigure) => {
    if (nextFigure.src && !String(nextFigure.alt || '').trim()) {
      setFigureSession({ target: { ...target, figure: nextFigure }, figure: nextFigure });
      return false;
    }
    applyPhotoToTarget(nextFigure.src, target, nextFigure);
    return true;
  };

  const openCropSession = (target, {
    kind = 'existing', file = null, objectUrl = null, displayName = 'page-photo.jpg', figure: figureOverride = null
  } = {}) => {
    if (!target) return;
    const figure = figureOverride
      ? mergeFigurePatch({}, figureOverride)
      : captionSlotToFigure(target.figure || { imageUrl: target.imageUrl });
    const sourceAssetId = kind === 'upload' ? '' : (figure.sourceAssetId || figure.assetId || '');
    const sourceAsset = assets.find((asset) => String(asset.id) === String(sourceAssetId || ''));
    if (sourceAssetId && figure.assetId !== sourceAssetId && !sourceAsset && !figure.sourceSrc) {
      setUploadError('The original asset for this crop is not available. Reload the asset library before editing the crop again.');
      return;
    }
    const sourceSrc = kind === 'upload' ? '' : (figure.sourceSrc || (!sourceAssetId ? figure.src : ''));
    const resolvedSource = sourceAsset?.dataUrl || sourceAsset?.data_url || sourceAsset?.fileUrl || sourceAsset?.file_url || '';
    const src = kind === 'upload' ? objectUrl : (resolvedSource || sourceSrc || figure.src);
    if (!src) {
      setUploadError('Choose or upload an image before opening the crop editor.');
      return;
    }
    setUploadError('');
    setCropSession({
      key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      src,
      originalUrl: src,
      objectUrl,
      file,
      displayName,
      rule: target.slotRule || getImageSlotRule({}),
      target,
      figure,
      assetId: kind === 'upload' ? '' : figure.assetId,
      sourceAssetId,
      sourceSrc,
      initialCrop: kind === 'upload' ? null : figure.crop
    });
  };

  const finishCropWithUpload = async (blob, size, crop) => {
    const session = cropSession;
    if (!session) return;
    setUploadingPhoto(true);
    setUploadError('');
    try {
      const figure = mergeFigurePatch(session.figure, { crop });
      let sourceAssetId = session.sourceAssetId || '';
      let sourceSrc = session.sourceSrc || '';
      if (session.file && !sourceAssetId) {
        const original = await createImageAsset(session.file, session.file.name, session.target, session.figure);
        sourceAssetId = original.id;
        sourceSrc = '';
        setCropSession((current) => current?.key === session.key ? { ...current, sourceAssetId, sourceSrc } : current);
      }
      if (!sourceAssetId && !sourceSrc && session.originalUrl && !String(session.originalUrl).startsWith('blob:')) {
        sourceSrc = session.originalUrl;
      }
      const derivative = await createImageAsset(blob, session.displayName || 'framed-photo.jpg', session.target, figure);
      const image = derivative.dataUrl || derivative.data_url || derivative.fileUrl || derivative.file_url;
      const nextFigure = mergeFigurePatch(figure, {
        assetId: derivative.id,
        sourceAssetId,
        sourceSrc,
        src: image,
        crop: { ...crop, width: size?.width || crop.width, height: size?.height || crop.height }
      });
      applyFigureWithAccessibilityCheck(session.target, nextFigure);
      closeCropSession();
    } catch (error) {
      setUploadError(error.message || 'Could not save the framed image. Your page is unchanged; you can retry or cancel.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const finishCropWithOriginal = async () => {
    const session = cropSession;
    if (!session) return;
    setUploadingPhoto(true);
    setUploadError('');
    try {
      let assetId = session.sourceAssetId || session.assetId || '';
      let sourceSrc = session.sourceSrc || '';
      let image = session.originalUrl;
      if (session.file && !assetId) {
        const original = await createImageAsset(session.file, session.file.name, session.target, session.figure);
        assetId = original.id;
        sourceSrc = '';
        image = original.dataUrl || original.data_url || original.fileUrl || original.file_url;
      }
      const nextFigure = mergeFigurePatch(session.figure, {
        assetId,
        sourceAssetId: assetId,
        sourceSrc,
        src: image,
        crop: null
      });
      applyFigureWithAccessibilityCheck(session.target, nextFigure);
      closeCropSession();
    } catch (error) {
      setUploadError(error.message || 'Could not use the original image. Your page is unchanged; you can retry or cancel.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const triggerPhotoUpload = (target) => {
    if (!editable) return;
    activePhotoTargetRef.current = target;
    setUploadError('');
    fileInputRef.current?.click();
  };

  const openStockImageSearch = (target) => {
    if (!editable) return;
    activePhotoTargetRef.current = target;
    setStockSlotRule(target?.slotRule || null);
    setUploadError('');
    setStockSearchInitialQuery([chapter?.title, chapter?.synopsis, project?.centralIdea]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ')
      .slice(0, 150));
    setStockSearchOpen(true);
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    const target = activePhotoTargetRef.current;
    event.target.value = '';
    if (!file || !project?.id || !chapter?.id || !target) return;
    setUploadError('');
    const objectUrl = URL.createObjectURL(file);
    const current = captionSlotToFigure(target.figure || { imageUrl: target.imageUrl });
    const figure = mergeFigurePatch(current, {
      assetId: '', sourceAssetId: '', sourceSrc: '', src: '', alt: '', crop: null, rights: null
    });
    // The original is retained when framing is applied so a later crop edit
    // starts from the source rather than compounding an earlier rendition.
    openCropSession(target, { kind: 'upload', file, objectUrl, displayName: file.name, figure });
  };

  const getCuratedPhotoSlots = (requiredCount) => {
    const existing = Array.isArray(pageData.captions) ? pageData.captions : [];
    return Array.from({ length: requiredCount }, (_, index) => {
      const current = existing[index] || {};
      return {
        ...current,
        title: current.title || current.caption || '',
        location: current.location || '',
        imageUrl: current.imageUrl || (index === 0 ? pageData.heroImageUrl : '') || defaultArtList[index % defaultArtList.length]
      };
    });
  };

  const renderPhotoSlot = ({ imageUrl, fallbackIndex = 0, target, heightClass = 'h-48', frameStyle = {} }) => {
    const resolvedUrl = imageUrl || defaultArtList[fallbackIndex % defaultArtList.length] || '/sample-artwork/nature-waterfall.jpg';
    const figure = captionSlotToFigure({ ...(target.figure || {}), imageUrl: resolvedUrl });
    const resolvedTarget = { ...target, figure, imageUrl: resolvedUrl };
    const targetWithRule = (event) => ({ ...resolvedTarget, slotRule: refineSlotRule(event, resolvedTarget, heightClass) });
    const figureNumber = Number(target.index || 0) + 1;
    return (
      <div data-image-slot="true" className={`relative w-full ${heightClass} overflow-hidden group`} style={frameStyle}>
        <BookImage
          src={resolvedUrl}
          alt={figure.alt || richHtmlToPlainText(figure.caption) || 'Book page artwork'}
          eager={fallbackIndex === 0}
          fetchPriority={fallbackIndex === 0 ? 'high' : 'auto'}
          skeletonStyle={{ backgroundColor: `${visualTemplate.accentColor || '#B68745'}14` }}
        />
        {editable && (
          <div className="absolute right-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center justify-end gap-1 opacity-95">
            <button
              type="button"
              onClick={(event) => triggerPhotoUpload(targetWithRule(event))}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900/90 px-2.5 py-1 text-[10px] font-extrabold text-white shadow"
            >
              {uploadingPhoto ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              <span>{uploadingPhoto ? 'Uploading…' : 'Upload'}</span>
            </button>
            <button
              type="button"
              onClick={(event) => openStockImageSearch(targetWithRule(event))}
              aria-label="Search Pexels and Pixabay for a book photo"
              title="Search Pexels and Pixabay"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-800/95 px-2.5 py-1 text-[10px] font-extrabold text-white shadow"
            >
              <Search className="h-3 w-3" />
              <span>Stock photos</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                const refinedTarget = targetWithRule(event);
                setFigureSession({ target: refinedTarget, figure: refinedTarget.figure });
              }}
              aria-label={`Edit figure ${figureNumber} details: alternative text, caption, crop, and rights`}
              title="Figure details and accessibility"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900/90 px-2.5 py-1 text-[10px] font-extrabold text-white shadow"
            >
              <Settings2 className="h-3 w-3" />
              <span>Figure details</span>
            </button>
            <button
              type="button"
              onClick={(event) => openCropSession(targetWithRule(event))}
              aria-label={`Edit image ${figureNumber}: crop and centre this photo for its frame`}
              title="Crop & centre this photo for its frame"
              className="inline-flex items-center gap-1 rounded-lg bg-white/95 px-2.5 py-1 text-[10px] font-extrabold text-slate-900 shadow"
            >
              <Crop className="h-3 w-3" />
              <span>Edit image</span>
            </button>
            {assets.length > 0 && (
              <select
                aria-label="Choose an uploaded image"
                value={imageUrl || ''}
                onChange={(event) => {
                  const selected = assets.find((asset) => String(asset.dataUrl || asset.data_url || asset.fileUrl || asset.file_url || '') === event.target.value);
                  if (!selected) return;
                  const nextFigure = figureFromAsset(selected, figure);
                  applyFigureWithAccessibilityCheck(resolvedTarget, nextFigure);
                }}
                className="max-w-[125px] rounded-lg bg-white/95 px-1.5 py-1 text-[10px] font-bold text-slate-900 shadow"
              >
                <option value="">Sample art</option>
                {assets.map((asset) => (
                  <option key={asset.id} value={asset.dataUrl || asset.data_url || asset.fileUrl || asset.file_url || ''}>{asset.title || asset.originalName || asset.fileName || asset.filename}</option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
    );
  };

  if (!project || !chapter) return null;

  return (
    <div className="space-y-3">
      {editable && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload an image for this page"
        />
      )}
      {editable && (
        <section
          className="space-y-3 rounded-2xl p-4 sm:p-5"
          style={{
            background: 'linear-gradient(155deg, #0D234C 0%, #081838 58%, #050F26 100%)',
            color: '#FDE08D',
            border: '1.5px solid rgba(229, 184, 75, 0.65)',
            boxShadow: '0 14px 35px rgba(0, 0, 0, 0.75)'
          }}
        >
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-bold sm:text-base">One page editor for every template</h2>
              <p className="text-[11px] text-[#F3D78B] sm:text-xs">
                Choose a layout for this page. Its colors, borders, and type follow the selected book template; writing tools and AI work the same in every category.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {savingPageLayout && <span role="status" className="inline-flex items-center gap-1 text-[10px]"><LoaderCircle className="h-3 w-3 animate-spin" /> Saving layout…</span>}
              <button
                type="button"
                aria-label="Flip page layout left or right"
                aria-pressed={isFlipped}
                onClick={async () => {
                  const next = !isFlipped;
                  setIsFlipped(next);
                  try {
                    await savePageControl('isFlipped', next);
                  } catch (error) {
                    setIsFlipped(!next);
                    setLayoutError(error.message || 'Could not save the layout direction.');
                  }
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
                style={{ background: 'linear-gradient(180deg, #FCE38A 0%, #E5B84B 52%, #C49122 100%)', color: '#061128', border: '1.5px solid #FFF3B8' }}
              >
                <FlipHorizontal className="h-3.5 w-3.5" /> Flip layout
              </button>
            </div>
          </div>
          <div
            role="group"
            aria-label={`Layout choices for Chapter ${chapterIndex + 1}, Page ${pageIndex + 1}`}
            className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5"
          >
            {pageStructures.map((structure) => {
              const isCurrent = selectedPageStructure === structure.index;
              return (
                <button
                  key={structure.index}
                  type="button"
                  disabled={savingPageLayout}
                  aria-label={`Use Layout ${structure.index + 1} for this page: ${structure.name}`}
                  aria-pressed={isCurrent}
                  onClick={() => handleSelectPageStructure(structure.index)}
                  title={`${structure.name} — ${structure.borderName}, ${structure.frameName}, ${structure.cardName}`}
                  className={`min-w-0 rounded-xl p-2 text-left transition hover:brightness-110 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE08D] ${isCurrent ? 'ring-2 ring-[#FDE08D]' : ''}`}
                  style={isCurrent
                    ? { background: 'linear-gradient(180deg, #FCE38A 0%, #E5B84B 100%)', color: '#061128', border: '1px solid #FFF3B8' }
                    : { backgroundColor: 'rgba(6, 17, 40, 0.9)', color: '#FDE08D', border: '1px solid rgba(229, 184, 75, 0.48)' }}
                >
                  <PageStructureMiniPreview categoryId={categoryId} template={visualTemplate} structureIndex={structure.index} compact />
                  <span className="mt-1 block text-[10px] font-extrabold uppercase tracking-wide">Layout {structure.index + 1}</span>
                  <span className="line-clamp-2 block text-[10px] leading-tight opacity-80">{structure.shortLabel.replace(/^Structure [IV]+ • /, '')}</span>
                </button>
              );
            })}
          </div>
          {layoutError && <p role="alert" className="text-xs text-rose-200">{layoutError}</p>}
          {uploadError && <p role="alert" className="text-xs text-rose-200">{uploadError}</p>}
        </section>
      )}

      <TemplateStructurePageRenderer
        key={`${chapter.id}:${pageIndex}:${selectedPageStructure}:${isFlipped ? 'flipped' : 'standard'}`}
        project={project}
        chapter={pageForEditor}
        chapterIndex={chapterIndex}
        totalChapters={totalChapters}
        pageIndex={pageIndex}
        totalPages={totalPages}
        chapterSummaries={chapterSummaries}
        categoryId={categoryId}
        visualTemplate={visualTemplate}
        structureIndex={selectedPageStructure}
        isFlipped={isFlipped}
        editable={editable}
        aiConfigured={aiConfigured}
        onOpenAiSettings={onOpenAiSettings}
        onSaveChapter={onSaveChapter}
        onRegisterSave={registerPageDraftSave}
        onRegisterPreview={registerPageDraftPreview}
        onDraftChange={onDraftChange}
        onBackToIndex={onBackToIndex}
        getCuratedPhotoSlots={getCuratedPhotoSlots}
        renderPhotoSlot={renderPhotoSlot}
        fontFamily={fontFamily}
      />
      <StockImageSearchModal
        open={stockSearchOpen}
        projectId={project.id}
        initialQuery={stockSearchInitialQuery}
        slotRule={stockSlotRule}
        onClose={() => setStockSearchOpen(false)}
        onImageSelected={(asset) => {
          const imageUrl = asset?.dataUrl || asset?.data_url || asset?.fileUrl || asset?.file_url;
          if (!imageUrl) return;
          const currentTarget = activePhotoTargetRef.current;
          if (!currentTarget) return;
          const target = { ...currentTarget, slotRule: stockSlotRule || currentTarget.slotRule || getImageSlotRule({}) };
          const current = captionSlotToFigure(target.figure || { imageUrl: target.imageUrl });
          const figure = figureFromAsset(asset, current);
          openCropSession(target, {
            kind: 'stock',
            displayName: asset?.title || asset?.originalName || 'stock-photo.jpg',
            figure
          });
        }}
        onAssetsChanged={onAssetsChanged}
        onOpenProviderSettings={onOpenAiSettings}
      />
      {figureSession && (
        <FigureInspector
          open
          value={figureSession.figure}
          assets={assets}
          semanticBlock={figureSession.target.semanticBlock}
          onCancel={() => setFigureSession(null)}
          onSave={(nextFigure) => {
            const target = figureSession.target;
            if (target.onFigureChange) target.onFigureChange(nextFigure);
            else applyPhotoToTarget(nextFigure.src, target, nextFigure);
            setFigureSession(null);
          }}
          onEditCrop={(nextFigure) => {
            const target = figureSession.target;
            setFigureSession(null);
            openCropSession({ ...target, figure: nextFigure }, { figure: nextFigure });
          }}
        />
      )}
      {cropSession && (
        <ImageCropEditor
          key={cropSession.key}
          open
          src={cropSession.src}
          rule={cropSession.rule}
          initialCrop={cropSession.initialCrop}
          title={cropSession.kind === 'existing' ? 'Crop & centre this photo' : 'Fit this photo to its frame'}
          applying={uploadingPhoto}
          onCancel={closeCropSession}
          onUseOriginal={finishCropWithOriginal}
          onApply={finishCropWithUpload}
        />
      )}
    </div>
  );
}
