import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function probeJira() {
  try {
    const projRes = await api.asApp().requestJira(route`/rest/api/3/project/search`);
    if (!projRes.ok) {
      return { ok: false, step: 'project-search', status: projRes.status, body: await readJson(projRes) };
    }
    const projects = (await readJson(projRes)).values || [];
    if (!projects.length) {
      return { ok: false, step: 'project-search', reason: 'no projects visible to the app' };
    }
    const project = projects.find((p) => p.projectTypeKey === 'software') || projects[0];

    const metaRes = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${project.key}/issuetypes`);
    if (!metaRes.ok) {
      return { ok: false, step: 'createmeta', project: project.key, status: metaRes.status, body: await readJson(metaRes) };
    }
    const meta = await readJson(metaRes);
    const rawTypes = meta.values || meta.issueTypes || [];
    const nonSub = rawTypes.filter((t) => !t.subtask);
    const preferred = ['Task', 'Story', 'Bug'];
    const issueType =
      nonSub.find((t) => preferred.includes(t.name)) ||
      nonSub.find((t) => t.name !== 'Epic') ||
      nonSub[0] ||
      rawTypes[0];
    if (!issueType) {
      return { ok: false, step: 'createmeta', reason: 'no issue types for project' };
    }

    const createRes = await api.asApp().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          project: { key: project.key },
          issuetype: { id: issueType.id },
          summary: '[SignalGraph] diagnostics probe',
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Automated integration probe from SignalGraph diagnostics.' }],
              },
            ],
          },
        },
      }),
    });
    const createJson = await readJson(createRes);
    if (!createRes.ok) {
      return { ok: true, write: false, project: project.key, issueType: issueType.name, status: createRes.status, body: createJson };
    }
    // Keep diagnostics from cluttering the project: delete the throwaway probe.
    let cleaned = false;
    try {
      const deleteRes = await api.asApp().requestJira(route`/rest/api/3/issue/${createJson.key}`, {
        method: 'DELETE',
      });
      cleaned = deleteRes.ok;
    } catch (e) {
      console.error('[probes] cleanup_failed', String(e));
    }
    return { ok: true, write: true, project: project.key, issueKey: createJson.key, cleaned };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

export async function probeConfluence() {
  try {
    const spacesRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?limit=1`);
    if (!spacesRes.ok) {
      return { ok: false, step: 'spaces', status: spacesRes.status, body: await readJson(spacesRes) };
    }
    const space = ((await readJson(spacesRes)).results || [])[0] || null;

    const pagesRes = await api.asApp().requestConfluence(route`/wiki/api/v2/pages?limit=1`);
    if (!pagesRes.ok) {
      return { ok: true, space: space && space.key, pageRead: false, status: pagesRes.status };
    }
    const page = ((await readJson(pagesRes)).results || [])[0] || null;

    let pageDetail = null;
    if (page) {
      const detailRes = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${page.id}?body-format=storage`);
      if (detailRes.ok) {
        const d = await readJson(detailRes);
        pageDetail = { id: d.id, title: d.title };
      }
    }
    return { ok: true, space: space && space.key, page: pageDetail };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

export async function probeKvs() {
  try {
    const ts = Date.now();
    await kvs.set('diag:probe', { ts });
    const got = await kvs.get('diag:probe');
    return { ok: Boolean(got && got.ts === ts), value: got };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

export async function runAllProbes() {
  const [jira, confluence, kvsResult] = await Promise.all([probeJira(), probeConfluence(), probeKvs()]);
  return { at: new Date().toISOString(), jira, confluence, kvs: kvsResult };
}
