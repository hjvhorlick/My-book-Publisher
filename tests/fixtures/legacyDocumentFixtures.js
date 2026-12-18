export const FIXTURE_IMAGE_URLS = Object.freeze({
  nested: 'data:image/png;base64,TkVTVEVELUE=',
  root: 'data:image/png;base64,Uk9PVC1B',
  cover: 'data:image/png;base64,Q09WRVItQQ==',
  author: 'data:image/png;base64,QVVUSE9SLUE=',
  introduction: 'data:image/png;base64,SU5UUk8tQQ==',
  unused: 'data:image/png;base64,VU5VU0VELUE='
});

/**
 * Frozen Phase 1 compatibility corpus. It intentionally mixes current page
 * arrays, legacy root-only fields, mirrored derived HTML, unknown future keys,
 * and image references stored as IDs, filenames, and data URLs.
 */
export const legacyDocumentFixture = {
  project: {
    id: 'proj-phase1-fixture',
    user_id: 'user-phase1-fixture',
    title: 'Phase 1 Compatibility Corpus',
    subtitle: 'Six categories and legacy shapes',
    author_name: 'Fixture Author',
    book_type: 'book',
    template_id: 'custom-fixture-template',
    coverConfig: {
      visualTemplateId: 'custom-visual-template',
      coverImageUrl: FIXTURE_IMAGE_URLS.cover,
      authorPhotoUrl: 'asset-cover-author',
      pageBg: '#FFFFFF',
      wordArt: { text: 'Fixture title', fillMode: 'outline' }
    },
    introduction: {
      title: 'Before the fixture',
      contentHtml: `<p>Introduction words stay visible.</p><figure data-asset-id="asset-introduction"><img src="${FIXTURE_IMAGE_URLS.introduction}" alt="Introduction figure" /></figure>`
    }
  },
  chapters: [
    {
      id: 'ch-fixture-photo',
      project_id: 'proj-phase1-fixture',
      title: 'Photobook chapter',
      section_type: 'photo_spread',
      layout_id: 'photo-gallery-grid',
      content_html: '<p>Photo root words.</p>',
      guidance_json: { purpose: 'Preserve the photo essay.' },
      structuredData: {
        pageStructure: 0,
        pages: [{
          id: 'page-photo-1',
          contentHtml: '<p>Photo root words.</p>',
          structuredData: {
            pageStructure: 0,
            structureName: 'Structure 1',
            curatorialNote: '<p>Nested gallery note.</p>',
            illustrationPrompt: 'SECRET_PRODUCTION_NOTE do not count this',
            captions: [{
              imageUrl: FIXTURE_IMAGE_URLS.nested,
              assetId: 'asset-nested',
              title: 'Nested caption',
              location: 'Fixture gallery'
             }]
          }
        }]
      }
    },
    {
      id: 'ch-fixture-cookbook',
      project_id: 'proj-phase1-fixture',
      title: 'Legacy cookbook chapter',
      section_type: 'recipe',
      layout_id: 'recipe-classic-card',
      content_html: '<p>Recipe root text.</p><figure data-asset-id="asset-root"></figure>',
      guidance_json: { purpose: 'Preserve legacy recipe fields.' },
      structuredData: {
        headnote: '<p>Recipe headnote words.</p>',
        ingredients: [{ quantity: '2', unit: 'tbsp', item: 'Fresh basil' }],
        steps: ['Mix gently.'],
        futureField: { nested: ['Keep this unknown value'] }
      }
    },
    {
      id: 'ch-fixture-magazine',
      project_id: 'proj-phase1-fixture',
      title: 'Magazine chapter',
      section_type: 'magazine_article',
      layout_id: 'magazine-two-column',
      content_html: '<p>Mirrored article text.</p>',
      guidance_json: {},
      structuredData: {
        articleBody: '<p>Mirrored article text.</p>',
        pullQuote: '<p>Unmirrored quotation words.</p>',
        columns: 2,
        backgroundColor: '#FFFFFF'
      }
    },
    {
      id: 'ch-fixture-storybook',
      project_id: 'proj-phase1-fixture',
      title: 'Storybook chapter',
      section_type: 'storybook_spread',
      layout_id: 'storybook-illustrated-spread',
      content_html: '<p>First story page.</p>',
      guidance_json: {},
      structuredData: {
        pages: [
          {
            id: 'page-story-1',
            contentHtml: '<p>First story page.</p>',
            structuredData: { storyText: '<p>First story page.</p>', illustrationPrompt: 'Production only' }
          },
          {
            id: 'page-story-2',
            contentHtml: '',
            structuredData: { storyText: '<p>Second page nested story words.</p>', pageStructure: 4 }
          }
        ]
      }
    },
    {
      id: 'ch-fixture-informational',
      project_id: 'proj-phase1-fixture',
      title: 'Informational chapter',
      section_type: 'informational_unit',
      layout_id: 'info-reference-unit',
      content_html: '',
      guidance_json: {},
      structuredData: {
        overview: '<p>Informational overview words.</p>',
        dataTable: {
          caption: 'Fixture comparison',
          headers: ['Name', 'Value'],
          rows: [['Alpha', 'Nested table value']]
        },
        diagramNodes: [{ step: '1', label: 'Nested diagram label', detail: 'Diagram detail words' }]
      }
    },
    {
      id: 'ch-fixture-book',
      project_id: 'proj-phase1-fixture',
      title: 'Book chapter',
      section_type: 'chapter',
      layout_id: 'longform-chapter',
      content_html: '<p>First manuscript page.</p>',
      guidance_json: { purpose: 'Keep every page.', completedCriteria: ['Opening'] },
      structuredData: {
        chapterText: '<p>First manuscript page.</p>',
        pages: [
          {
            id: 'page-book-1',
            contentHtml: '<p>First manuscript page.</p>',
            structuredData: { chapterText: '<p>First manuscript page.</p>', pageStructure: 0 }
          },
          {
            id: 'page-book-2',
            title: 'Later page',
            contentHtml: '<p>Later manuscript page survives.</p>',
            structuredData: { marginNote: '<p>Later margin note.</p>', pageStructure: 3 }
          }
        ]
      }
    }
  ],
  assets: [
    { id: 'asset-nested', project_id: 'proj-phase1-fixture', filename: 'asset-nested.png', data_url: FIXTURE_IMAGE_URLS.nested, original_name: 'nested.png' },
    { id: 'asset-root', project_id: 'proj-phase1-fixture', filename: 'asset-root.png', data_url: FIXTURE_IMAGE_URLS.root, original_name: 'root.png' },
    { id: 'asset-cover', project_id: 'proj-phase1-fixture', filename: 'asset-cover.png', data_url: FIXTURE_IMAGE_URLS.cover, original_name: 'cover.png' },
    { id: 'asset-cover-author', project_id: 'proj-phase1-fixture', filename: 'asset-cover-author.png', data_url: FIXTURE_IMAGE_URLS.author, original_name: 'author.png' },
    { id: 'asset-introduction', project_id: 'proj-phase1-fixture', filename: 'asset-introduction.png', data_url: FIXTURE_IMAGE_URLS.introduction, original_name: 'introduction.png' },
    { id: 'asset-unused', project_id: 'proj-phase1-fixture', filename: 'asset-unused.png', data_url: FIXTURE_IMAGE_URLS.unused, original_name: 'unused.png' }
  ],
  notes: [
    {
      id: 'note-fixture-research',
      project_id: 'proj-phase1-fixture',
      note_type: 'research',
      title: 'Fixture source note',
      content: 'Preserve this note and its link to the book chapter.',
      metadata_json: JSON.stringify({ source: 'Fixture archive', futureNoteField: { keep: true } }),
      linked_chapter_id: 'ch-fixture-book',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z'
    }
  ],
  customTemplates: [
    {
      id: 'custom-fixture-template',
      user_id: 'user-phase1-fixture',
      name: 'Fixture custom template',
      category: 'Custom Templates',
      book_type: 'book',
      stages_json: JSON.stringify([{ stageKey: 'chapter-1', title: 'Fixture stage', futureStageField: { keep: true } }]),
      enabled_tools_json: JSON.stringify(['concepts', 'outlines']),
      default_front_matter_json: JSON.stringify(['title_page']),
      created_at: '2026-01-01T00:00:00.000Z'
    }
  ],
  formatting: {
    project_id: 'proj-phase1-fixture',
    trim_size: '6x9',
    body_font: 'Newsreader',
    margin_inner_mm: 22
  },
  metadata: {
    project_id: 'proj-phase1-fixture',
    copyright_holder: 'Fixture Author',
    copyright_year: '2026',
    long_description: 'Fixture publishing metadata remains intact.',
    front_matter_json: JSON.stringify({ dedication: { enabled: true, content: 'For fixture readers.', futureField: 'keep' } }),
    back_matter_json: JSON.stringify({}),
    updated_at: '2026-01-01T00:00:00.000Z'
  }
};

export function fixtureProjectAsDbRow() {
  const { coverConfig, introduction, ...project } = legacyDocumentFixture.project;
  return {
    ...project,
    cover_config_json: JSON.stringify(coverConfig),
    introduction_json: JSON.stringify(introduction)
  };
}

export function fixtureChapterAsDbRow(chapter) {
  const { structuredData, guidance_json, ...rest } = chapter;
  return {
    order_index: 0,
    subtitle: '',
    synopsis: '',
    word_count: 0,
    target_words: 2500,
    status: 'drafting',
    is_optional: 0,
    version: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...rest,
    structured_data_json: JSON.stringify(structuredData || {}),
    guidance_json: JSON.stringify(guidance_json || {})
  };
}
