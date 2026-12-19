// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadExportFile } from '../src/api/client';

function mockResponse({ body, contentType, status = 200 }) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : '' },
    json: vi.fn().mockImplementation(async () => (typeof body === 'string' ? JSON.parse(body) : body)),
    blob: vi.fn().mockResolvedValue(new Blob([typeof body === 'string' ? body : JSON.stringify(body)], { type: contentType }))
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('export download client', () => {
  it('passes a chapter scope and downloads a successful JSON project backup', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ body: '%PDF', contentType: 'application/pdf' }))
      .mockResolvedValueOnce(mockResponse({ body: { project: { id: 'book-1' }, chapters: [] }, contentType: 'application/json' }));
    vi.stubGlobal('fetch', fetchMock);
    window.URL.createObjectURL = vi.fn(() => 'blob:export');
    window.URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await downloadExportFile('book-1', 'pdf', 'chapter.pdf', { chapterId: 'chapter / 1' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/publishing/book-1/export/pdf?chapterId=chapter%20%2F%201');

    const result = await downloadExportFile('book-1', 'json', 'book-backup.json');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/publishing/book-1/export/json');
    expect(result.filename).toBe('book-backup.json');
    expect(result.size).toBeGreaterThan(0);
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('still rejects a JSON error payload returned for a publication format', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      body: { error: 'Complete the chapter first.' }, contentType: 'application/json', status: 200
    })));
    await expect(downloadExportFile('book-1', 'epub', 'book.epub')).rejects.toThrow('Complete the chapter first.');
  });
});
