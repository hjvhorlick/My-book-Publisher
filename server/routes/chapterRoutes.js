const express = require('express');
const crypto = require('node:crypto');
const { db, sanitizeRichHtmlServer, sanitizeSemanticHtml, syncStructuredContentToHtml } = require('../db');
const { requireAuth, verifyProjectOwnership } = require('../auth');
const { formatChapterRow } = require('./projectRoutes');
const { mergeStructuredData, parseObject, parseObjectDetailed, applyChapterDesignSnapshot, validateChapterDesignSnapshot } = require('../documentContract');
const { collectChapterContent } = require('../documentTraversal');
const { insertChapterVersion, createInitialChapterVersion, formatChapterVersion, withTransaction } = require('../versioning');
const {
  model,
  canonicalFromRow,
  deriveFromCanonical,
  canonicalForChapter,
  serializeCanonical,
  chapterFromRow,
  syncCanonicalRowInDb
} = require('../canonicalDocument');

const router = express.Router({ mergeParams: true });
const modelSynchronizeCanonical = model.synchronizeCanonicalCompatibility;
const { applyCanonicalSemanticPatch, canonicalPageHasSemanticBlocks } = require('../../shared/semanticFormatting.mjs');

function defaultStructuredDataForSection(sectionType, title) {
  if (sectionType === 'recipe') {
    return {
      course: 'Main Course',
      prepTime: '20 mins',
      cookTime: '35 mins',
      servings: '4 servings',
      difficulty: 'Easy',
      dietaryTags: ['Seasonal', 'House Favorite'],
      headnote: `The story and flavor inspiration behind ${title || 'this dish'}.`,
      ingredients: [
        { quantity: '2', unit: 'tbsp', item: 'extra-virgin olive oil', group: 'Base' },
        { quantity: '1', unit: 'tsp', item: 'flaky sea salt', group: 'Seasoning' }
      ],
      steps: [
        'Prepare and measure all fresh ingredients before heating the pan.',
        'Season generously and cook over medium-high heat until golden and fragrant.'
      ],
      chefNotes: 'Serve warm with crusty sourdough or toasted seeds.',
      pairingSuggestion: 'Crisp Chenin Blanc or sparkling botanical water',
      photoUrl: '',
      photoCaption: ''
    };
  }
  if (sectionType === 'magazine_article') {
    return {
      kicker: 'FEATURE STORY',
      headline: title || 'Feature Headline',
      deck: 'A compelling subheadline that frames the visual spread.',
      byline: 'By Studio Contributor',
      columns: 2,
      pullQuote: '“Design is the quiet dialogue between light, proportion, and human touch.”',
      sidebarTitle: 'Quick Dossier',
      sidebarItems: ['Key highlight 1', 'Key highlight 2'],
      backgroundColor: '#FFFFFF',
      accentColor: '#991B1B',
      blocks: [
        { id: `blk-${crypto.randomUUID().slice(0, 6)}`, type: 'headline', content: title || 'Feature Headline', span: 'full', align: 'left' },
        { id: `blk-${crypto.randomUUID().slice(0, 6)}`, type: 'pullquote', content: '“Great editorial design lets every image and column breathe.”', span: 'half', align: 'center' }
      ]
    };
  }
  if (sectionType === 'informational_unit') {
    return {
      unitNumber: 'Unit',
      learningObjectives: ['Understand the core framework', 'Apply the reference table'],
      calloutType: 'Key Concept',
      calloutTitle: 'Essential Principle',
      calloutBody: 'Summarize the most important takeaway in two crisp sentences.',
      diagramTitle: 'System Architecture Diagram',
      diagramNodes: [
        { step: '1', label: 'Input', detail: 'Primary signals & raw observations' },
        { step: '2', label: 'Process', detail: 'Analysis, synthesis & transformation' },
        { step: '3', label: 'Output', detail: 'Verified result & practical application' }
      ],
      dataTable: {
        caption: 'Comparative Reference Matrix',
        headers: ['Category', 'Primary Characteristic', 'Practical Application'],
        rows: [
          ['Tier 1', 'High velocity, low overhead', 'Rapid prototyping & field studies'],
          ['Tier 2', 'Balanced durability & scale', 'Standard production workflows']
        ]
      },
      keyTerms: [
        { term: 'Core Term', definition: 'Clear, concise definition for the glossary and margin note.' }
      ],
      references: ['Primary Source Reference (2026)']
    };
  }
  if (sectionType === 'storybook_spread') {
    return {
      spreadNumber: 1,
      illustrationPrompt: 'Warm watercolor and ink illustration filling the left page',
      illustrationPosition: 'left-page',
      illustrationAspect: 'square',
      backgroundColor: '#FFFBEB',
      textOverlayStyle: 'storybook-serif',
      readAloudTip: 'Pause gently before the final line of the spread.',
      storyText: 'In the quiet glow of morning, the lanterns along the river began to hum.'
    };
  }
  if (sectionType === 'photo_spread') {
    return {
      galleryStyle: 'two-up-facing',
      backgroundColor: '#FAFAFA',
      curatorialNote: 'Selected plates from the series.',
      photos: [
        { title: 'Plate I', location: 'Studio Archive', cameraSpec: '50mm • f/2.8', caption: 'Morning light across limestone.', aspect: 'landscape' },
        { title: 'Plate II', location: 'Studio Archive', cameraSpec: '35mm • f/4', caption: 'Shadow study at dusk.', aspect: 'portrait' }
      ]
    };
  }
  if (sectionType === 'workbook_exercise') {
    return {
      moduleBadge: 'PRACTICE LAB',
      estimatedTime: '15 mins',
      frameworkSummary: 'Read the prompt carefully and complete the structured exercises below.',
      checklistItems: [
        'Define the primary goal for this week',
        'Identify the single highest-leverage action'
      ],
      reflectionPrompts: [
        { prompt: 'What obstacle has been slowing your momentum, and how can you simplify it today?', lines: 4 },
        { prompt: 'What will success look and feel like 30 days from now?', lines: 4 }
      ],
      assessmentScale: {
        question: 'Rate your current clarity on this topic (1 = Low, 10 = High)',
        minLabel: '1 — Unclear',
        maxLabel: '10 — Crystal Clear'
      }
    };
  }
  return {};
}

function defaultLayoutForSection(sectionType) {
  const map = {
    recipe: 'recipe-classic-card',
    magazine_article: 'magazine-two-column',
    informational_unit: 'info-reference-unit',
    storybook_spread: 'storybook-illustrated-spread',
    photo_spread: 'photo-gallery-grid',
    workbook_exercise: 'workbook-interactive-sheet',
    chapter: 'longform-chapter'
  };
  return map[sectionType] || 'longform-chapter';
}

// List chapters
router.get('/', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }
  const rows = db.prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY order_index ASC').all(req.params.projectId);
  return res.json({ chapters: rows.map(formatChapterRow) });
});

// Create chapter / page / recipe / spread
router.post('/', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  try {
    const {
      title = 'New Section',
      subtitle = '',
      sectionType = 'chapter',
      layoutId,
      structuredData,
      contentHtml = '',
      synopsis = '',
      targetWords = 1500,
      isOptional = false,
      guidance = {}
    } = req.body || {};
    if (structuredData !== undefined && (!structuredData || typeof structuredData !== 'object' || Array.isArray(structuredData))) {
      return res.status(400).json({ error: 'structuredData must be an object.' });
    }

    const maxOrderRow = db.prepare('SELECT MAX(order_index) as maxIdx FROM chapters WHERE project_id = ?').get(req.params.projectId);
    const nextOrder = (maxOrderRow && maxOrderRow.maxIdx !== null) ? Number(maxOrderRow.maxIdx) + 1 : 0;
    const chId = `ch-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const resolvedLayout = layoutId || defaultLayoutForSection(sectionType);
    const hasStructuredPatch = structuredData && Object.keys(structuredData).length > 0;
    const resolvedStructured = hasStructuredPatch
      ? mergeStructuredData({}, structuredData)
      : defaultStructuredDataForSection(sectionType, title);
    const finalHtml = syncStructuredContentToHtml(sectionType, resolvedStructured, contentHtml);
    const safeGuidance = guidance && typeof guidance === 'object' && !Array.isArray(guidance) ? guidance : {};
    const defaultGuidance = {
      purpose: safeGuidance.purpose || `Develop the content and visual layout of "${title}".`,
      accomplish: safeGuidance.accomplish || 'Engage the reader and advance the publication’s central promise.',
      questions: safeGuidance.questions || ['What is the key takeaway or visual focus of this page?'],
      approaches: safeGuidance.approaches || ['Lead with clarity and strong hierarchy.'],
      subtopics: safeGuidance.subtopics || ['Opening', 'Core Content', 'Takeaway'],
      example: safeGuidance.example || '',
      commonOmissions: safeGuidance.commonOmissions || [],
      completionCriteria: safeGuidance.completionCriteria || ['Drafted content', 'Checked page layout'],
      completedCriteria: safeGuidance.completedCriteria || [],
      customNotes: safeGuidance.customNotes || ''
    };
    const chapterRow = {
      id: chId,
      project_id: req.params.projectId,
      stage_key: `custom-${nextOrder + 1}`,
      title: String(title).trim() || 'Untitled Section',
      subtitle: String(subtitle || '').trim(),
      section_type: sectionType,
      layout_id: resolvedLayout,
      structured_data_json: JSON.stringify(resolvedStructured),
      order_index: nextOrder,
      content_html: finalHtml,
      synopsis: String(synopsis || '').trim(),
      word_count: 0,
      target_words: Number(targetWords) || 1500,
      status: 'drafting',
      is_optional: isOptional ? 1 : 0,
      guidance_json: JSON.stringify(defaultGuidance),
      version: 1,
      created_at: now,
      updated_at: now
    };
    chapterRow.word_count = collectChapterContent(chapterRow).wordCount;

    withTransaction(() => {
      db.prepare(`
        INSERT INTO chapters (id, project_id, stage_key, title, subtitle, section_type, layout_id, structured_data_json, order_index, content_html, synopsis, word_count, target_words, status, is_optional, guidance_json, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'drafting', ?, ?, 1, ?, ?)
      `).run(
        chapterRow.id,
        chapterRow.project_id,
        chapterRow.stage_key,
        chapterRow.title,
        chapterRow.subtitle,
        chapterRow.section_type,
        chapterRow.layout_id,
        chapterRow.structured_data_json,
        chapterRow.order_index,
        chapterRow.content_html,
        chapterRow.synopsis,
        chapterRow.word_count,
        chapterRow.target_words,
        chapterRow.is_optional,
        chapterRow.guidance_json,
        now,
        now
      );
      createInitialChapterVersion(chId, { label: 'Page created', createdAt: now });
      db.prepare('UPDATE projects SET updated_at = ?, last_opened_chapter_id = ? WHERE id = ?').run(now, chId, req.params.projectId);
    });

    const row = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chId);
    return res.status(201).json({ chapter: formatChapterRow(row) });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to create chapter.', details: error.message });
  }
});

// Batch apply layout across single page, selected pages, or entire publication without losing content
router.post('/apply-layout', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const { layoutId, scope = 'single', chapterIds = [], sectionTypeFilter = null } = req.body || {};
  if (!layoutId) {
    return res.status(400).json({ error: 'layoutId is required.' });
  }

  const now = new Date().toISOString();
  if (scope === 'all') {
    if (sectionTypeFilter) {
      db.prepare('UPDATE chapters SET layout_id = ?, updated_at = ? WHERE project_id = ? AND section_type = ?')
        .run(layoutId, now, req.params.projectId, sectionTypeFilter);
    } else {
      db.prepare('UPDATE chapters SET layout_id = ?, updated_at = ? WHERE project_id = ?')
        .run(layoutId, now, req.params.projectId);
    }
  } else if (Array.isArray(chapterIds) && chapterIds.length > 0) {
    const stmt = db.prepare('UPDATE chapters SET layout_id = ?, updated_at = ? WHERE id = ? AND project_id = ?');
    chapterIds.forEach(id => stmt.run(layoutId, now, id, req.params.projectId));
  }

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, req.params.projectId);
  const rows = db.prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY order_index ASC')
    .all(req.params.projectId)
    .map((row) => syncCanonicalRowInDb(db, row));
  return res.json({ chapters: rows.map(formatChapterRow) });
});

// Reorder chapters
router.put('/reorder', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }

  const now = new Date().toISOString();
  const stmt = db.prepare('UPDATE chapters SET order_index = ?, updated_at = ? WHERE id = ? AND project_id = ?');
  orderedIds.forEach((id, idx) => {
    stmt.run(idx, now, id, req.params.projectId);
  });

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, req.params.projectId);
  const rows = db.prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY order_index ASC')
    .all(req.params.projectId)
    .map((row) => syncCanonicalRowInDb(db, row));
  return res.json({ chapters: rows.map(formatChapterRow) });
});

// Update / Autosave chapter or specialized page
router.put('/:chapterId', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const cur = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(req.params.chapterId, req.params.projectId);
  if (!cur) {
    return res.status(404).json({ error: 'Chapter not found.' });
  }

  const {
    title,
    subtitle,
    sectionType,
    layoutId,
    structuredData,
    contentHtml,
    synopsis,
    targetWords,
    status,
    isOptional,
    guidance,
    createSnapshot = false,
    snapshotLabel = 'Saved checkpoint',
    expectedVersion,
    canonicalData,
    semanticPatch
  } = req.body || {};

  if (expectedVersion !== undefined && (!Number.isInteger(Number(expectedVersion)) || Number(expectedVersion) !== Number(cur.version || 1))) {
    return res.status(409).json({
      error: 'This chapter changed after it was loaded. Reload the latest version before saving.',
      code: 'REVISION_CONFLICT',
      expectedVersion: Number(expectedVersion),
      currentVersion: Number(cur.version || 1),
      chapter: formatChapterRow(cur)
    });
  }
  if (structuredData !== undefined && (!structuredData || typeof structuredData !== 'object' || Array.isArray(structuredData))) {
    return res.status(400).json({ error: 'structuredData must be an object.' });
  }
  if (guidance !== undefined && (!guidance || typeof guidance !== 'object' || Array.isArray(guidance))) {
    return res.status(400).json({ error: 'guidance must be an object.' });
  }

  try {
    let nextSectionType = sectionType !== undefined ? String(sectionType) : cur.section_type;
    let nextLayoutId = layoutId !== undefined ? String(layoutId) : (cur.layout_id || 'longform-chapter');
    const storedStructured = parseObjectDetailed(cur.structured_data_json, {});
    const storedGuidance = parseObjectDetailed(cur.guidance_json, {});
    const invalidFields = [
      storedStructured.error ? { field: 'structuredData', message: storedStructured.error } : null,
      storedGuidance.error ? { field: 'guidance', message: storedGuidance.error } : null
    ].filter(Boolean);
    if (invalidFields.length > 0) {
      return res.status(409).json({
        error: 'Legacy chapter JSON needs review before saving. The stored payload was not changed or replaced with an empty object.',
        code: 'INVALID_LEGACY_JSON',
        fields: invalidFields,
        currentVersion: Number(cur.version || 1)
      });
    }

    let storedCanonical = null;
    if (cur.canonical_data_json) {
      try {
        storedCanonical = canonicalFromRow(cur);
      } catch (error) {
        return res.status(409).json({
          error: 'Stored canonical chapter JSON needs review before saving. The stored payload was not changed.',
          code: error.code || 'INVALID_CANONICAL_JSON',
          details: error.details || error.message
        });
      }
    }

    let canonicalInput = canonicalData;
    if (semanticPatch !== undefined) {
      const baseCanonical = canonicalInput || storedCanonical || canonicalForChapter(chapterFromRow(cur));
      canonicalInput = applyCanonicalSemanticPatch(baseCanonical, semanticPatch);
    }

    let derivedCanonical = null;
    if (canonicalInput !== undefined) {
      try {
        derivedCanonical = deriveFromCanonical(canonicalInput, formatChapterRow(cur));
        nextSectionType = derivedCanonical.sectionType || nextSectionType;
        nextLayoutId = derivedCanonical.layoutId || nextLayoutId;
      } catch (error) {
        return res.status(error.status || 400).json({
          error: error.message,
          code: error.code || 'INVALID_CANONICAL_DOCUMENT',
          details: error.details
        });
      }
    }

    const currentStructured = storedStructured.value;
    const mergedStructured = derivedCanonical
      ? (derivedCanonical.structuredData || currentStructured)
      : structuredData !== undefined
        ? mergeStructuredData(currentStructured, structuredData)
        : currentStructured;

    let nextHtml = derivedCanonical
      ? sanitizeSemanticHtml(String(derivedCanonical.contentHtml ?? cur.content_html ?? ''))
      : sanitizeRichHtmlServer(contentHtml !== undefined ? String(contentHtml) : cur.content_html);
    if (Array.isArray(mergedStructured.pages)) {
      mergedStructured.pages = mergedStructured.pages.map((page) => (
        page && typeof page === 'object' && !Array.isArray(page)
          ? {
              ...page,
              ...(page.contentHtml !== undefined ? { contentHtml: derivedCanonical ? sanitizeSemanticHtml(String(page.contentHtml || '')) : sanitizeRichHtmlServer(String(page.contentHtml || '')) } : {}),
              ...(page.subtitle !== undefined ? { subtitle: sanitizeRichHtmlServer(String(page.subtitle || '')) } : {})
            }
          : page
      ));
    }
    const derivedHasSemantics = Boolean(derivedCanonical && (canonicalInput.pages || []).some(canonicalPageHasSemanticBlocks));
    if (nextSectionType === 'recipe' && (structuredData || derivedCanonical) && !derivedHasSemantics) {
      nextHtml = syncStructuredContentToHtml('recipe', mergedStructured, nextHtml);
    }

    const currentGuidance = storedGuidance.value;
    const mergedGuidance = derivedCanonical
      ? (derivedCanonical.guidance || currentGuidance)
      : guidance !== undefined
        ? mergeStructuredData(currentGuidance, guidance)
        : currentGuidance;
    const nextVersion = Number(cur.version || 1) + 1;
    const now = new Date().toISOString();
    const nextRow = {
      ...cur,
      title: derivedCanonical
        ? (String(derivedCanonical.title || '').trim() || cur.title)
        : title !== undefined ? (String(title).trim() || cur.title) : cur.title,
      subtitle: derivedCanonical
        ? sanitizeRichHtmlServer(String(derivedCanonical.subtitle || '').trim())
        : subtitle !== undefined ? sanitizeRichHtmlServer(String(subtitle).trim()) : cur.subtitle,
      section_type: nextSectionType,
      layout_id: nextLayoutId,
      structured_data_json: JSON.stringify(mergedStructured),
      content_html: nextHtml,
      synopsis: derivedCanonical && derivedCanonical.synopsis !== undefined
        ? String(derivedCanonical.synopsis)
        : synopsis !== undefined ? String(synopsis) : cur.synopsis,
      word_count: 0,
      target_words: derivedCanonical && derivedCanonical.targetWords !== undefined
        ? Number(derivedCanonical.targetWords) || cur.target_words
        : targetWords !== undefined ? Number(targetWords) || cur.target_words : cur.target_words,
      status: derivedCanonical?.status || (status !== undefined ? String(status) : cur.status),
      is_optional: derivedCanonical && derivedCanonical.isOptional !== undefined
        ? (derivedCanonical.isOptional ? 1 : 0)
        : isOptional !== undefined ? (isOptional ? 1 : 0) : cur.is_optional,
      guidance_json: JSON.stringify(mergedGuidance),
      version: nextVersion,
      updated_at: now
    };
    nextRow.word_count = collectChapterContent(nextRow).wordCount;
    const canonicalToStore = derivedCanonical
      ? modelSynchronizeCanonical(canonicalInput, chapterFromRow(nextRow))
      : canonicalForChapter(chapterFromRow(nextRow), storedCanonical);
    nextRow.canonical_data_json = serializeCanonical(canonicalToStore);

    const updated = withTransaction(() => {
      const result = db.prepare(`
        UPDATE chapters
        SET title = ?, subtitle = ?, section_type = ?, layout_id = ?,
            structured_data_json = ?, content_html = ?, synopsis = ?,
            word_count = ?, target_words = ?, status = ?, is_optional = ?,
            guidance_json = ?, canonical_data_json = ?, version = ?, updated_at = ?
        WHERE id = ? AND project_id = ? AND version = ?
      `).run(
        nextRow.title,
        nextRow.subtitle,
        nextRow.section_type,
        nextRow.layout_id,
        nextRow.structured_data_json,
        nextRow.content_html,
        nextRow.synopsis,
        nextRow.word_count,
        nextRow.target_words,
        nextRow.status,
        nextRow.is_optional,
        nextRow.guidance_json,
        nextRow.canonical_data_json,
        nextRow.version,
        nextRow.updated_at,
        cur.id,
        req.params.projectId,
        cur.version
      );
      if (Number(result.changes || 0) !== 1) {
        const conflict = new Error('Chapter revision changed during save.');
        conflict.code = 'REVISION_CONFLICT';
        throw conflict;
      }

      const persisted = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(cur.id, req.params.projectId);
      const wordDiff = Math.abs(nextRow.word_count - Number(cur.word_count || 0));
      if (createSnapshot || wordDiff >= 25) {
        insertChapterVersion({
          chapterRow: persisted,
          versionNumber: nextVersion,
          label: snapshotLabel,
          createdAt: now
        });
      }
      db.prepare('UPDATE projects SET updated_at = ?, last_opened_chapter_id = ? WHERE id = ?')
        .run(now, cur.id, req.params.projectId);
      return persisted;
    });

    return res.json({
      chapter: formatChapterRow(updated),
      savedAt: now,
      version: nextVersion,
      wordCountSource: 'shared-document-traversal'
    });
  } catch (error) {
    if (error.code === 'INVALID_SEMANTIC_PATCH') {
      return res.status(400).json({ error: error.message, code: error.code });
    }
    if (error.code === 'REVISION_CONFLICT') {
      const latest = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(cur.id, req.params.projectId);
      return res.status(409).json({
        error: 'This chapter changed after it was loaded. Reload the latest version before saving.',
        code: 'REVISION_CONFLICT',
        currentVersion: Number(latest?.version || cur.version || 1),
        chapter: latest ? formatChapterRow(latest) : undefined
      });
    }
    return res.status(500).json({ error: 'Failed to save chapter.', details: error.message });
  }
});

// Duplicate chapter / page
router.post('/:chapterId/duplicate', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const orig = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(req.params.chapterId, req.params.projectId);
  if (!orig) {
    return res.status(404).json({ error: 'Chapter not found.' });
  }

  const maxOrderRow = db.prepare('SELECT MAX(order_index) as maxIdx FROM chapters WHERE project_id = ?').get(req.params.projectId);
  const nextOrder = (maxOrderRow && maxOrderRow.maxIdx !== null) ? Number(maxOrderRow.maxIdx) + 1 : 0;
  const newId = `ch-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO chapters (id, project_id, stage_key, title, subtitle, section_type, layout_id, structured_data_json, order_index, content_html, synopsis, word_count, target_words, status, is_optional, guidance_json, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    newId,
    req.params.projectId,
    orig.stage_key,
    `${orig.title} (Copy)`,
    orig.subtitle,
    orig.section_type,
    orig.layout_id || 'longform-chapter',
    orig.structured_data_json || '{}',
    nextOrder,
    orig.content_html,
    orig.synopsis,
    orig.word_count,
    orig.target_words,
    orig.status,
    orig.is_optional,
    orig.guidance_json,
    now,
    now
  );
  const row = db.prepare('SELECT * FROM chapters WHERE id = ?').get(newId);
  // Do not copy the source canonical identity. Derive a fresh projection from
  // the duplicated legacy row before creating its complete baseline.
  const canonicalJson = serializeCanonical(canonicalForChapter(chapterFromRow(row)));
  db.prepare('UPDATE chapters SET canonical_data_json = ? WHERE id = ?').run(canonicalJson, newId);
  row.canonical_data_json = canonicalJson;
  createInitialChapterVersion(newId, { label: 'Duplicated page baseline', createdAt: now });

  return res.status(201).json({ chapter: formatChapterRow(row) });
});

// Delete chapter
router.delete('/:chapterId', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const existing = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(req.params.chapterId, req.params.projectId);
  if (!existing) {
    return res.status(404).json({ error: 'Chapter not found.' });
  }

  db.prepare('DELETE FROM chapters WHERE id = ?').run(req.params.chapterId);

  const remaining = db.prepare('SELECT id FROM chapters WHERE project_id = ? ORDER BY order_index ASC').all(req.params.projectId);
  const stmt = db.prepare('UPDATE chapters SET order_index = ? WHERE id = ?');
  remaining.forEach((r, idx) => stmt.run(idx, r.id));
  db.prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY order_index ASC')
    .all(req.params.projectId)
    .forEach((row) => syncCanonicalRowInDb(db, row));

  return res.json({ success: true });
});

// Get chapter version history
router.get('/:chapterId/versions', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const versions = db.prepare(`
    SELECT * FROM chapter_versions
    WHERE chapter_id = ? AND project_id = ?
    ORDER BY created_at DESC
    LIMIT 30
  `).all(req.params.chapterId, req.params.projectId);

  return res.json({
    versions: versions.map((version) => formatChapterVersion(version, {
      includeDesign: req.query.includeDesign === 'true'
    }))
  });
});

// Restore a complete design when available; legacy HTML snapshots remain explicitly partial.
router.post('/:chapterId/restore/:versionId', requireAuth, (req, res) => {
  const ownership = verifyProjectOwnership(req.params.projectId, req.user.id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const ver = db.prepare('SELECT * FROM chapter_versions WHERE id = ? AND chapter_id = ? AND project_id = ?')
    .get(req.params.versionId, req.params.chapterId, req.params.projectId);
  if (!ver) {
    return res.status(404).json({ error: 'Version snapshot not found.' });
  }
  const cur = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?')
    .get(req.params.chapterId, req.params.projectId);
  if (!cur) {
    return res.status(404).json({ error: 'Chapter not found.' });
  }
  if (cur.canonical_data_json) {
    try {
      canonicalFromRow(cur);
    } catch (error) {
      return res.status(409).json({
        error: 'Stored canonical chapter JSON needs review before restoring. No content was changed.',
        code: error.code || 'INVALID_CANONICAL_JSON',
        details: error.details || error.message
      });
    }
  }

  const { expectedVersion } = req.body || {};
  if (expectedVersion !== undefined && (!Number.isInteger(Number(expectedVersion)) || Number(expectedVersion) !== Number(cur.version || 1))) {
    return res.status(409).json({
      error: 'This chapter changed after the version history was loaded. Reload before restoring.',
      code: 'REVISION_CONFLICT',
      currentVersion: Number(cur.version || 1),
      chapter: formatChapterRow(cur)
    });
  }

  const hasDesignPayload = Boolean(ver.design_json && ver.design_json.trim() && ver.design_json !== '{}');
  const design = hasDesignPayload ? parseObject(ver.design_json, null) : null;
  const designValidation = hasDesignPayload
    ? validateChapterDesignSnapshot(design)
    : { valid: false, errors: ['Legacy HTML-only snapshot.'] };
  if (hasDesignPayload && !designValidation.valid) {
    return res.status(409).json({
      error: 'The design snapshot failed integrity validation and was not restored.',
      code: 'INVALID_DESIGN_SNAPSHOT',
      details: designValidation.errors
    });
  }

  const now = new Date().toISOString();
  const preRestoreVersion = Number(cur.version || 1) + 1;
  const restoreVersion = Number(cur.version || 1) + 2;
  const restoreMode = designValidation.valid ? 'complete' : 'legacy-partial';

  try {
    const updated = withTransaction(() => {
      let nextRow;
      if (restoreMode === 'complete') {
        nextRow = applyChapterDesignSnapshot(design, cur);
        nextRow.version = restoreVersion;
        nextRow.updated_at = now;
        nextRow.word_count = collectChapterContent(nextRow).wordCount;
        const result = db.prepare(`
          UPDATE chapters
          SET stage_key = ?, title = ?, subtitle = ?, section_type = ?, layout_id = ?,
              structured_data_json = ?, content_html = ?, synopsis = ?, word_count = ?,
              target_words = ?, status = ?, is_optional = ?, guidance_json = ?,
              canonical_data_json = ?, version = ?, updated_at = ?
          WHERE id = ? AND project_id = ? AND version = ?
        `).run(
          nextRow.stage_key,
          nextRow.title,
          nextRow.subtitle,
          nextRow.section_type,
          nextRow.layout_id,
          nextRow.structured_data_json,
          nextRow.content_html,
          nextRow.synopsis,
          nextRow.word_count,
          nextRow.target_words,
          nextRow.status,
          nextRow.is_optional,
          nextRow.guidance_json,
          nextRow.canonical_data_json,
          nextRow.version,
          nextRow.updated_at,
          cur.id,
          req.params.projectId,
          cur.version
        );
        if (Number(result.changes || 0) !== 1) {
          const conflict = new Error('Chapter revision changed during restore.');
          conflict.code = 'REVISION_CONFLICT';
          throw conflict;
        }
      } else {
        const legacyWordCount = collectChapterContent({
          ...cur,
          title: ver.title,
          content_html: ver.content_html
        }).wordCount;
        const result = db.prepare(`
          UPDATE chapters
          SET title = ?, content_html = ?, word_count = ?, version = ?, updated_at = ?
          WHERE id = ? AND project_id = ? AND version = ?
        `).run(
          ver.title,
          ver.content_html,
          legacyWordCount,
          restoreVersion,
          now,
          cur.id,
          req.params.projectId,
          cur.version
        );
        if (Number(result.changes || 0) !== 1) {
          const conflict = new Error('Chapter revision changed during restore.');
          conflict.code = 'REVISION_CONFLICT';
          throw conflict;
        }
      }

      // Preserve both sides of the recovery action in the same transaction.
      insertChapterVersion({
        chapterRow: cur,
        versionNumber: preRestoreVersion,
        label: `Before restore from v${ver.version_number}`,
        createdAt: now
      });
      let persisted = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?')
        .get(cur.id, req.params.projectId);
      if (restoreMode !== 'complete' || !persisted.canonical_data_json) {
        const previousCanonical = restoreMode === 'complete' ? null : canonicalFromRow(cur);
        const synchronized = canonicalForChapter(chapterFromRow(persisted), previousCanonical);
        const canonicalJson = serializeCanonical(synchronized);
        db.prepare('UPDATE chapters SET canonical_data_json = ? WHERE id = ? AND project_id = ?')
          .run(canonicalJson, cur.id, req.params.projectId);
        persisted = { ...persisted, canonical_data_json: canonicalJson };
      }
      insertChapterVersion({
        chapterRow: persisted,
        versionNumber: restoreVersion,
        label: `Restored from v${ver.version_number}`,
        createdAt: now
      });
      db.prepare('UPDATE projects SET updated_at = ?, last_opened_chapter_id = ? WHERE id = ?')
        .run(now, cur.id, req.params.projectId);
      return persisted;
    });

    return res.json({
      chapter: formatChapterRow(updated),
      version: Number(updated.version || restoreVersion),
      restoreMode,
      warning: restoreMode === 'legacy-partial'
        ? 'Legacy snapshot restored title/HTML only; current structured pages, layout, and guidance were preserved.'
        : null
    });
  } catch (error) {
    if (error.code === 'REVISION_CONFLICT') {
      const latest = db.prepare('SELECT * FROM chapters WHERE id = ? AND project_id = ?').get(cur.id, req.params.projectId);
      return res.status(409).json({
        error: 'This chapter changed during restore. Reload the latest version and try again.',
        code: 'REVISION_CONFLICT',
        currentVersion: Number(latest?.version || cur.version || 1)
      });
    }
    return res.status(500).json({ error: 'Failed to restore chapter version.', details: error.message });
  }
});

module.exports = router;
