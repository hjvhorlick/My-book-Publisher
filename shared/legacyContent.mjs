import { normalizeRichHtml } from './richText.mjs';

/**
 * Derive the legacy interchange HTML from the same category fields that the
 * current template editor uses. This is a compatibility serializer, not a
 * second visual renderer; the existing React templates still own layout.
 */
export function deriveLegacyContentHtml(categoryId, dataValue = {}) {
  const data = dataValue && typeof dataValue === 'object' ? dataValue : {};
  const recipeIngredientText = Array.isArray(data.ingredients)
    ? data.ingredients.map((item) =>
        typeof item === 'string'
          ? item
          : `${item.quantity || item.amount || ''} ${item.unit || ''} ${item.item || ''}`.trim()
      ).join('\n')
    : '';
  const asFieldHtml = (value) => {
    if (Array.isArray(value)) return normalizeRichHtml(value.join('\n'));
    return normalizeRichHtml(value || '');
  };
  let contentBlocks;
  if (categoryId === 'cookbook') {
    const ingredients = asFieldHtml(data.ingredientsHtml || recipeIngredientText);
    const steps = asFieldHtml(data.stepsHtml || data.steps);
    const chefNotes = asFieldHtml(data.chefNotes);
    contentBlocks = [
      ingredients && `<h2>Ingredients</h2>${ingredients}`,
      steps && `<h2>Preparation Steps</h2>${steps}`,
      chefNotes && `<h2>Chef’s Note</h2>${chefNotes}`
    ];
  } else {
    const fieldsByCategory = {
      photobook: [data.curatorialNote, ...(Array.isArray(data.captions) ? data.captions.map((photo) => photo?.title) : [])],
      magazine: [data.articleBody, data.pullQuote, data.sidebarContent],
      storybook: [data.storyText, data.moral],
      informational: [data.overview, data.calloutBody, data.roadmapSteps, data.comparisonLeft, data.comparisonRight, data.tableNotes],
      book: [data.chapterText, data.epigraph, data.marginNote, data.pullQuote]
    }[categoryId] || [];
    contentBlocks = fieldsByCategory.map(asFieldHtml);
  }
  return contentBlocks.filter(Boolean).join('');
}

/** Build the exact page-editor patch shape used by the compatibility renderer. */
export function buildLegacyPageSavePatch({
  categoryId,
  titleValue = '',
  subtitleValue = '',
  dataValue = {},
  sectionType,
  layoutId,
  preserveLayoutFields = false
}) {
  const contentHtml = deriveLegacyContentHtml(categoryId, dataValue);
  const pageContentData = { ...(dataValue || {}) };
  if (!preserveLayoutFields) {
    delete pageContentData.pageStructure;
    delete pageContentData.mosaicVariant;
    delete pageContentData.isFlipped;
  }
  return {
    title: titleValue,
    subtitle: subtitleValue,
    sectionType,
    layoutId,
    structuredData: pageContentData,
    contentHtml
  };
}
