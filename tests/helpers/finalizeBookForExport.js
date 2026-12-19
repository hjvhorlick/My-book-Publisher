import request from 'supertest';

/** Finalize an API fixture through the same author-facing routes as the UI. */
export async function finalizeBookForExport(app, token, projectId) {
  const auth = { Authorization: `Bearer ${token}` };
  const detail = await request(app).get(`/api/projects/${projectId}`).set(auth);
  if (detail.status !== 200) throw new Error(`Could not load export fixture ${projectId}: ${detail.status}`);

  for (const chapter of detail.body.chapters || []) {
    if (chapter.status === 'completed' || chapter.status === 'skipped') continue;
    const saved = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth)
      .send({ status: 'completed', expectedVersion: chapter.version });
    if (saved.status !== 200) {
      throw new Error(`Could not complete chapter ${chapter.id}: ${saved.status} ${JSON.stringify(saved.body)}`);
    }
  }

  const project = await request(app)
    .put(`/api/projects/${projectId}`)
    .set(auth)
    .send({ status: 'completed' });
  if (project.status !== 200) {
    throw new Error(`Could not complete book ${projectId}: ${project.status} ${JSON.stringify(project.body)}`);
  }
  return project.body.project;
}
