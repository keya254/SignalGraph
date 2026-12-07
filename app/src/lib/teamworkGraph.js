import api from '@forge/api';
import { kvs } from '@forge/kvs';

// Teamwork Graph is queried as the USER (never asApp). Requires persisted Cypher
// queries registered against this app (Query Builder) plus read:graph:* scopes.
// When unconfigured/unavailable we return a status so the UI can show a labelled
// local-mapping fallback instead of fabricating edges.

// GraphQL wrapper for a persisted user->teams Cypher query.
const USER_TEAMS_GRAPHQL = `
query signalgraph_userTeams($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges {
      node {
        columns {
          key
          value {
            __typename
            ... on CypherQueryResultListNode {
              nodes {
                id
                data {
                  __typename
                  ... on AtlassianTeam {
                    id
                    displayName
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

export async function getGraphConfig() {
  return (await kvs.get('config:graph')) || {};
}

export async function setGraphConfig(partial) {
  const current = await getGraphConfig();
  const next = { ...current, ...partial };
  await kvs.set('config:graph', next);
  return next;
}

// Connectivity probe (no persisted query required).
export async function echoGraph() {
  const res = await api.asUser().requestTeamworkGraph(`query { echo(myString: "SignalGraph") }`);
  const json = await res.json();
  return json && json.data ? json.data.echo : null;
}

function parseTeams(json) {
  const teams = [];
  const edges = (json && json.data && json.data.customQuery && json.data.customQuery.edges) || [];
  for (const edge of edges) {
    const columns = (edge && edge.node && edge.node.columns) || [];
    for (const col of columns) {
      if (col.key !== 'teams' || !col.value) continue;
      const nodes = col.value.nodes || [];
      for (const n of nodes) {
        const d = n && n.data;
        if (d) teams.push({ id: d.id, displayName: d.displayName });
      }
    }
  }
  return teams;
}

export async function fetchUserTeams(userAri, queryKey) {
  const res = await api
    .asUser()
    .requestTeamworkGraph(USER_TEAMS_GRAPHQL, { queryKey, queryParams: { id: userAri } });
  const json = await res.json();
  if (json && json.errors && json.errors.length) {
    throw new Error(`graph_errors:${JSON.stringify(json.errors).slice(0, 200)}`);
  }
  return parseTeams(json);
}

// Enrich a base graph with Teamwork Graph teams for the current user.
// Returns { graph, graphStatus, teams }.
export async function enrichWithGraph(baseGraph, userAri) {
  const cfg = await getGraphConfig();
  if (!cfg || !cfg.queryKey) {
    return { graph: baseGraph, graphStatus: 'not_configured' };
  }
  if (!userAri) {
    return { graph: baseGraph, graphStatus: 'no_user_context' };
  }
  try {
    const teams = await fetchUserTeams(userAri, cfg.queryKey);
    if (!teams.length) {
      return { graph: baseGraph, graphStatus: 'empty', teams: [] };
    }
    const nodes = baseGraph.nodes.slice();
    const edges = baseGraph.edges.slice();
    const observedAt = new Date().toISOString();
    teams.forEach((team, i) => {
      const id = `team-${team.id || i}`;
      nodes.push({
        id,
        position: { x: 700, y: 160 + i * 120 },
        data: {
          label: `Team: ${team.displayName}\nconfigured · Teamwork Graph`,
          meta: {
            kind: 'team',
            status: 'configured',
            health: 'unknown',
            lifecycle: null,
            freshness: observedAt,
            observedStatus: null,
            observationSummary: null,
            provenance: 'Teamwork Graph (as current user)',
            basis: 'team membership query',
            lastVerifiedAt: observedAt,
          },
        },
        style: {
          padding: 12,
          borderRadius: 8,
          border: '1.5px solid #B8ACF6',
          background: '#F3F0FF',
          fontSize: 13,
          lineHeight: 1.45,
          fontWeight: 600,
          width: 240,
          whiteSpace: 'pre-wrap',
          color: '#172B4D',
        },
      });
      edges.push({
        id: `e-owner-${id}`,
        source: 'owner',
        target: id,
        type: 'smoothstep',
        animated: false,
        label: 'team member (graph)',
        data: {
          edgeType: 'configured',
          provenance: 'Teamwork Graph (as current user)',
          basis: 'team membership query — not incident causality',
          lastVerifiedAt: observedAt,
        },
        labelStyle: { fill: '#6554C0', fontSize: 11, fontWeight: 600 },
        labelBgStyle: { fill: '#FFFFFF', fillOpacity: 0.85 },
        markerEnd: { type: 'arrowclosed', color: '#6554C0', width: 22, height: 22 },
        style: { stroke: '#6554C0', strokeWidth: 2 },
      });
    });
    return { graph: { nodes, edges }, graphStatus: 'ok', teams };
  } catch (e) {
    return { graph: baseGraph, graphStatus: 'error', error: String(e) };
  }
}
